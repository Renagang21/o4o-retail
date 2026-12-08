import { and, eq, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { audit } from './audit.js';
import type { Db } from './db/client.js';
import { contentAssets, organizations, tradeDocumentPhotos } from './db/schema/index.js';
import { contentAssetKey, orgPrefix, tradePhotoKey, type BucketKind, type FileStore } from './storage.js';

/*
 * 저장 파일 점검·이전·정리 (운영자가 명령으로 실행한다. scripts/storage.ts).
 * - census: DB 에 남은 파일 / 저장소로 옮긴 파일 수와 크기
 * - migrate: DB(bytea) 파일을 저장소로 올리고 다시 내려받아 해시를 대조한 뒤 storage_key 를 적는다.
 *   --purge-db-bytes 를 줄 때만 DB 쪽 바이트를 비운다 (대조가 끝난 행만).
 * - verify: storage_key 가 있는 행을 내려받아 해시를 대조한다.
 * - orphans: 저장소에는 있는데 DB 가 가리키지 않는 파일을 찾는다 (--delete 로 지운다).
 * - purge-closed: 파기 예정일(계약 종료일 + 7일, 없으면 종료 후 7일)이 된 종료 사업체의 저장 파일을 지운다 (약국 O4O 계약 종료 정책 계승).
 *   같은 명령에서 바뀐(교체·삭제된) 거래장 사진 중 30일 지난 것도 지운다(DB 바이트·저장소 파일 모두).
 *   확정된 거래장의 현재 사진은 증빙이므로 자동으로 지우지 않는다.
 */

export const CLOSED_PURGE_GRACE_DAYS = 7;
export const REPLACED_PHOTO_RETENTION_DAYS = 30;

const hex = (b: Buffer) => createHash('sha256').update(b).digest('hex');
/** 사진 해시는 바이트, 콘텐츠 이미지 해시는 base64 문자열 기준으로 저장돼 있다 */
const photoHash = hex;
const assetHash = (b: Buffer) => createHash('sha256').update(b.toString('base64')).digest('hex');

export async function census(db: Db) {
  const q = async (table: typeof tradeDocumentPhotos | typeof contentAssets) => {
    const [r] = await db
      .select({
        inDb: sql<number>`count(*) filter (where ${table.storageKey} is null)::int`,
        inDbBytes: sql<number>`coalesce(sum(${table.size}) filter (where ${table.storageKey} is null), 0)::bigint`,
        inStore: sql<number>`count(*) filter (where ${table.storageKey} is not null)::int`,
        inStoreBytes: sql<number>`coalesce(sum(${table.size}) filter (where ${table.storageKey} is not null), 0)::bigint`,
        bothKept: sql<number>`count(*) filter (where ${table.storageKey} is not null and ${table.bytes} is not null)::int`,
      })
      .from(table);
    return { ...r!, inDbBytes: Number(r!.inDbBytes), inStoreBytes: Number(r!.inStoreBytes) };
  };
  return { tradePhotos: await q(tradeDocumentPhotos), contentAssets: await q(contentAssets) };
}

interface Report {
  checked: number;
  moved: number;
  failed: { id: string; reason: string }[];
}

export async function migrate(db: Db, files: FileStore, opts: { purgeDbBytes?: boolean; limit?: number } = {}): Promise<{ tradePhotos: Report; contentAssets: Report }> {
  const limit = opts.limit ?? 500;
  const run = async (
    bucket: BucketKind,
    rows: { id: string; orgId: string; sha256: string; mimeType: string; bytes: Buffer | null; key: string }[],
    hash: (b: Buffer) => string,
    save: (id: string, key: string, purge: boolean) => Promise<void>,
  ): Promise<Report> => {
    const report: Report = { checked: 0, moved: 0, failed: [] };
    for (const r of rows) {
      report.checked++;
      if (!r.bytes || hash(r.bytes) !== r.sha256) {
        report.failed.push({ id: r.id, reason: 'DB 바이트의 해시가 기록과 다름 (옮기지 않음)' });
        continue;
      }
      try {
        const existing = await files.get(bucket, r.key);
        if (!existing) await files.put(bucket, r.key, r.bytes, { contentType: r.mimeType, metadata: { orgId: r.orgId, migratedFrom: 'db' } });
        // 다시 내려받아 대조한다
        const back = await files.get(bucket, r.key);
        if (!back || hash(back) !== r.sha256) {
          report.failed.push({ id: r.id, reason: '저장소에서 내려받은 파일의 해시가 다름' });
          continue;
        }
        await save(r.id, r.key, !!opts.purgeDbBytes);
        report.moved++;
      } catch (e) {
        report.failed.push({ id: r.id, reason: `저장소 오류: ${(e as Error).message.slice(0, 120)}` });
      }
    }
    return report;
  };

  const photos = await db
    .select({ id: tradeDocumentPhotos.id, orgId: tradeDocumentPhotos.orgId, documentId: tradeDocumentPhotos.documentId, sha256: tradeDocumentPhotos.sha256, mimeType: tradeDocumentPhotos.mimeType, bytes: tradeDocumentPhotos.bytes })
    .from(tradeDocumentPhotos)
    .where(isNull(tradeDocumentPhotos.storageKey))
    .limit(limit);
  const tradePhotos = await run(
    'private',
    photos.map((p) => ({ ...p, key: tradePhotoKey(p.orgId, p.documentId, p.id) })),
    photoHash,
    async (id, key, purge) => {
      await db
        .update(tradeDocumentPhotos)
        .set({ storageKey: key, ...(purge ? { bytes: null } : {}) })
        .where(and(eq(tradeDocumentPhotos.id, id), isNull(tradeDocumentPhotos.storageKey)));
    },
  );

  const assets = await db
    .select({ id: contentAssets.id, orgId: contentAssets.orgId, sha256: contentAssets.sha256, mimeType: contentAssets.mimeType, bytes: contentAssets.bytes })
    .from(contentAssets)
    .where(isNull(contentAssets.storageKey))
    .limit(limit);
  const assetReport = await run(
    'public',
    assets.map((a) => ({ ...a, key: contentAssetKey(a.orgId, a.id) })),
    assetHash,
    async (id, key, purge) => {
      await db
        .update(contentAssets)
        .set({ storageKey: key, ...(purge ? { bytes: null } : {}) })
        .where(and(eq(contentAssets.id, id), isNull(contentAssets.storageKey)));
    },
  );

  // 이미 옮겼고 대조가 끝난 행의 DB 바이트만 비운다
  if (opts.purgeDbBytes) {
    const v = await verify(db, files, { limit });
    const bad = new Set([...v.tradePhotos.failed, ...v.contentAssets.failed].map((f) => f.id));
    for (const p of await db.select({ id: tradeDocumentPhotos.id }).from(tradeDocumentPhotos).where(and(isNotNull(tradeDocumentPhotos.storageKey), isNotNull(tradeDocumentPhotos.bytes))).limit(limit)) {
      if (!bad.has(p.id)) await db.update(tradeDocumentPhotos).set({ bytes: null }).where(eq(tradeDocumentPhotos.id, p.id));
    }
    for (const a of await db.select({ id: contentAssets.id }).from(contentAssets).where(and(isNotNull(contentAssets.storageKey), isNotNull(contentAssets.bytes))).limit(limit)) {
      if (!bad.has(a.id)) await db.update(contentAssets).set({ bytes: null }).where(eq(contentAssets.id, a.id));
    }
  }
  return { tradePhotos, contentAssets: assetReport };
}

export async function verify(db: Db, files: FileStore, opts: { limit?: number } = {}) {
  const limit = opts.limit ?? 5000;
  const check = async (bucket: BucketKind, rows: { id: string; key: string | null; sha256: string }[], hash: (b: Buffer) => string): Promise<Report> => {
    const report: Report = { checked: 0, moved: 0, failed: [] };
    for (const r of rows) {
      report.checked++;
      const b = await files.get(bucket, r.key!).catch(() => null);
      if (!b) report.failed.push({ id: r.id, reason: '저장소에 파일이 없음' });
      else if (hash(b) !== r.sha256) report.failed.push({ id: r.id, reason: '해시가 다름' });
    }
    return report;
  };
  const photos = await db
    .select({ id: tradeDocumentPhotos.id, key: tradeDocumentPhotos.storageKey, sha256: tradeDocumentPhotos.sha256 })
    .from(tradeDocumentPhotos)
    .innerJoin(organizations, eq(organizations.id, tradeDocumentPhotos.orgId))
    .where(and(isNotNull(tradeDocumentPhotos.storageKey), isNull(organizations.filesPurgedAt)))
    .limit(limit);
  const assets = await db
    .select({ id: contentAssets.id, key: contentAssets.storageKey, sha256: contentAssets.sha256 })
    .from(contentAssets)
    .where(isNotNull(contentAssets.storageKey))
    .limit(limit);
  return { tradePhotos: await check('private', photos, photoHash), contentAssets: await check('public', assets, assetHash) };
}

/** 저장소에는 있는데 DB 가 가리키지 않는 파일 */
export async function orphans(db: Db, files: FileStore, opts: { delete?: boolean } = {}) {
  const known = new Set<string>();
  for (const r of await db.select({ k: tradeDocumentPhotos.storageKey }).from(tradeDocumentPhotos).where(isNotNull(tradeDocumentPhotos.storageKey))) known.add(`private/${r.k}`);
  for (const r of await db.select({ k: contentAssets.storageKey }).from(contentAssets).where(isNotNull(contentAssets.storageKey))) known.add(`public/${r.k}`);
  const found: string[] = [];
  for (const bucket of ['private', 'public'] as const) {
    for (const k of await files.list(bucket, 'orgs/')) {
      if (!known.has(`${bucket}/${k}`)) {
        found.push(`${bucket}/${k}`);
        if (opts.delete) await files.remove(bucket, k);
      }
    }
  }
  return { orphans: found, deleted: !!opts.delete };
}

/**
 * 해지 후 유예 기간이 지난 사업체의 저장 파일을 지운다.
 * 거래 기록(전표 내용)은 남기고, 사진·이미지 파일과 그 행만 지운다.
 */
export async function purgeClosed(db: Db, files: FileStore, opts: { now?: Date; dryRun?: boolean } = {}) {
  const now = opts.now ?? new Date();
  const cutoff = new Date(now.getTime() - CLOSED_PURGE_GRACE_DAYS * 86400_000);
  const due = await db
    .select({ id: organizations.id, name: organizations.name, closedAt: organizations.closedAt })
    .from(organizations)
    .where(
      and(
        eq(organizations.status, 'closed'),
        isNull(organizations.filesPurgedAt),
        // 계약 해지로 정한 파기 예정일이 있으면 그날, 없으면(이전 방식) 종료 후 7일
        or(
          lte(organizations.dataPurgeOn, new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10)),
          and(isNull(organizations.dataPurgeOn), lte(organizations.closedAt, cutoff)),
        ),
      ),
    );
  const result: { orgId: string; objects: number }[] = [];
  for (const org of due) {
    let objects = 0;
    for (const bucket of ['private', 'public'] as const) {
      const keys = await files.list(bucket, orgPrefix(org.id));
      objects += keys.length;
      if (!opts.dryRun) for (const k of keys) await files.remove(bucket, k);
    }
    if (!opts.dryRun) {
      await db.transaction(async (tx) => {
        await tx.delete(tradeDocumentPhotos).where(eq(tradeDocumentPhotos.orgId, org.id));
        await tx.delete(contentAssets).where(eq(contentAssets.orgId, org.id));
        await tx.update(organizations).set({ filesPurgedAt: now }).where(eq(organizations.id, org.id));
        await audit(tx, { actorUserId: null, orgId: org.id, action: 'organization.files_purged', targetType: 'organization', targetId: org.id, detail: { objects } });
      });
    }
    result.push({ orgId: org.id, objects });
  }
  return { cutoff: cutoff.toISOString(), purged: result, dryRun: !!opts.dryRun };
}

/**
 * 바뀐 거래장 사진(교체·삭제로 replacedAt 이 있는 행) 중 보관 기간(30일)이 지난 것을 지운다.
 * 저장소 파일을 먼저 지우고(없으면 이미 지운 것으로 본다), 지운 행만 DB 에서 삭제한다.
 * 저장소가 설정되지 않았으면 DB 에만 있는 사진만 지우고, 저장소 파일이 있는 행은 남긴다.
 */
export async function purgeReplacedPhotos(db: Db, files: FileStore | null, opts: { now?: Date; dryRun?: boolean; limit?: number } = {}) {
  const now = opts.now ?? new Date();
  const cutoff = new Date(now.getTime() - REPLACED_PHOTO_RETENTION_DAYS * 86400_000);
  const due = await db
    .select({ id: tradeDocumentPhotos.id, orgId: tradeDocumentPhotos.orgId, storageKey: tradeDocumentPhotos.storageKey })
    .from(tradeDocumentPhotos)
    .where(and(isNotNull(tradeDocumentPhotos.replacedAt), lte(tradeDocumentPhotos.replacedAt, cutoff)))
    .limit(opts.limit ?? 5000);
  const removable: typeof due = [];
  let kept = 0;
  for (const p of due) {
    if (!p.storageKey) removable.push(p);
    else if (!files) kept++;
    else if (opts.dryRun) removable.push(p);
    else {
      try {
        await files.remove('private', p.storageKey);
        removable.push(p);
      } catch {
        kept++; // 다음 실행에서 다시 시도한다
      }
    }
  }
  if (!opts.dryRun && removable.length) {
    await db.transaction(async (tx) => {
      await tx.delete(tradeDocumentPhotos).where(inArray(tradeDocumentPhotos.id, removable.map((p) => p.id)));
      const byOrg = new Map<string, number>();
      for (const p of removable) byOrg.set(p.orgId, (byOrg.get(p.orgId) ?? 0) + 1);
      for (const [orgId, photos] of byOrg)
        await audit(tx, { actorUserId: null, orgId, action: 'trade_document.replaced_photos_purged', targetType: 'organization', targetId: orgId, detail: { photos, retentionDays: REPLACED_PHOTO_RETENTION_DAYS } });
    });
  }
  return { cutoff: cutoff.toISOString(), purged: removable.length, kept, dryRun: !!opts.dryRun };
}
