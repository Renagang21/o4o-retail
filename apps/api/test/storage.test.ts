import { PHOTO_RIGHTS_TERMS } from '@o4o-retail/shared';
import { randomUUID } from 'node:crypto';
import { createHash } from 'node:crypto';
import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { contentAssets, organizations, tradeDocumentPhotos } from '../src/db/schema/index.js';
import { createMemoryStore } from '../src/storage.js';
import { census, migrate, orphans, purgeClosed, purgeReplacedPhotos, verify } from '../src/storage-tasks.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 파일 저장소 수용시험 (약국 O4O GCS 정책 계승).
 * 비공개/공개 버킷 분리 · DB 에는 메타데이터만 · 권한 확인 후 내려받기 · 원본/사본 독립 ·
 * 저장소 삭제 실패 시 기록 유지 · DB 파일 이전·해시 대조 · 해지 7일 후 정리.
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;
const files = createMemoryStore();

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const PNG2 = Buffer.concat([PNG, Buffer.from([0, 1, 2, 3])]);

beforeAll(async () => {
  t = await createTestApp({ files });
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

async function org(kind: 'store' | 'supplier', label: string) {
  const owner = await signUp(t, label);
  const id = await activeOrg(admin, owner, kind, `${label} ${kind === 'store' ? '매장' : '공급'}`);
  return { owner, id };
}
/** 공개되지 않은 이미지는 그 사업체 구성원만 받으므로, 필요하면 구성원 쿠키로 요청한다 */
const pub = async (url: string, cookie?: string) => {
  const r = await t.app.inject({ method: 'GET', url, headers: cookie ? { cookie } : {} });
  return { status: r.statusCode, headers: r.headers, body: r.rawPayload };
};
const doc = {
  documentType: 'purchase',
  sellerName: '예시 유통',
  documentNumber: 'INV-1',
  issuedOn: '2026-12-01',
  taxTreatment: 'excluded',
  rows: [{ id: 'r1', productName: '수분크림', quantity: '1', unitPrice: '1000', amount: '1000' }],
};

describe('거래명세서 사진: 비공개 버킷', () => {
  it('사진은 비공개 버킷에 두고 DB 에는 키만, 내려받기는 권한 확인 후, 다른 사업체는 못 본다', async () => {
    const s = await org('store', 'gs');
    const other = await org('store', 'gs-other');
    const d = await s.owner.request('POST', '/api/org/trade-documents', { org: s.id, body: { requestId: randomUUID(), document: { ...doc, documentNumber: `INV-${randomUUID().slice(0, 6)}` } } });
    expect(d.status).toBe(200);
    const up = await s.owner.request('POST', `/api/org/trade-documents/${d.body.id}/photos`, { org: s.id, body: { expectedVersion: d.body.version, dataBase64: PNG.toString('base64') } });
    expect(up.status).toBe(200);
    const [row] = await t.db.select().from(tradeDocumentPhotos).where(eq(tradeDocumentPhotos.documentId, d.body.id));
    expect(row!.bytes).toBeNull();
    expect(row!.storageKey).toBe(`orgs/${s.id}/trade-documents/${d.body.id}/${row!.id}`);
    const obj = files.objects.get(`private/${row!.storageKey}`)!;
    expect(obj.bytes.equals(PNG)).toBe(true);
    expect(obj.metadata).toMatchObject({ orgId: s.id, documentId: d.body.id });
    expect(files.objects.has(`public/${row!.storageKey}`)).toBe(false);

    const get = await t.app.inject({ method: 'GET', url: `/api/org/trade-documents/${d.body.id}/photos/1`, headers: { cookie: s.owner.cookies, 'x-org-id': s.id } });
    expect(get.statusCode).toBe(200);
    expect(get.headers['cache-control']).toBe('private, no-store');
    expect(get.rawPayload.equals(PNG)).toBe(true);
    // 다른 사업체·로그인 없이
    expect((await other.owner.request('GET', `/api/org/trade-documents/${d.body.id}/photos/1`, { org: other.id })).status).toBe(404);
    expect((await t.app.inject({ method: 'GET', url: `/api/org/trade-documents/${d.body.id}/photos/1` })).statusCode).toBe(401);

    // 기록이 실패하면(판 충돌) 올린 파일을 지운다
    const before = files.objects.size;
    const stale = await s.owner.request('POST', `/api/org/trade-documents/${d.body.id}/photos`, { org: s.id, body: { expectedVersion: 1, dataBase64: PNG2.toString('base64') } });
    expect(stale.status).toBe(409);
    expect(files.objects.size).toBe(before);

    // 초안 삭제: 저장소 삭제가 실패하면 전표를 남기고, 다시 하면 지워진다
    const cur = await s.owner.request('GET', `/api/org/trade-documents/${d.body.id}`, { org: s.id });
    files.failNextRemove = true;
    const fail = await s.owner.request('POST', `/api/org/trade-documents/${d.body.id}/delete`, { org: s.id, body: { expectedVersion: cur.body.version } });
    expect(fail.status).toBe(503);
    expect(fail.body.error.code).toBe('MEDIA_STORAGE_DELETE_FAILED');
    expect((await s.owner.request('GET', `/api/org/trade-documents/${d.body.id}`, { org: s.id })).status).toBe(200);
    const ok = await s.owner.request('POST', `/api/org/trade-documents/${d.body.id}/delete`, { org: s.id, body: { expectedVersion: cur.body.version } });
    expect(ok.status).toBe(200);
    expect(files.objects.has(`private/${row!.storageKey}`)).toBe(false);
  });
});

describe('콘텐츠 이미지: 공개 콘텐츠 버킷', () => {
  it('공개 버킷에 두고 /pub/m 으로만 보이며, 사본은 별도 파일이라 원본을 지워도 남는다', async () => {
    const sup = await org('supplier', 'gsup');
    const s = await org('store', 'gstore');
    const img = await sup.owner.request('POST', '/api/org/content-assets', { org: sup.id, body: { name: 'a.png', dataBase64: PNG.toString('base64'), rightsConfirmed: true, rightsTermsVersion: PHOTO_RIGHTS_TERMS.version } });
    expect(img.status).toBe(200);
    const [a] = await t.db.select().from(contentAssets).where(eq(contentAssets.id, img.body.id));
    expect(a!.bytes).toBeNull();
    expect(a!.storageKey).toBe(`orgs/${sup.id}/content-assets/${img.body.id}`);
    expect(files.objects.has(`public/${a!.storageKey}`)).toBe(true);
    expect((await pub(img.body.path)).status).toBe(404); // 아직 공개된 곳에서 쓰지 않음
    const served = await pub(img.body.path, sup.owner.cookies);
    expect(served.status).toBe(200);
    expect(served.body.equals(PNG)).toBe(true);

    const orig = await sup.owner.request('POST', '/api/org/contents', { org: sup.id, body: { requestId: randomUUID(), title: '안내', body: `<p>x</p><img src="${img.body.path}">` } });
    await sup.owner.request('POST', `/api/org/contents/${orig.body.id}/status`, { org: sup.id, body: { expectedVersion: 1, status: 'ready' } });
    const copy = await s.owner.request('POST', '/api/org/shared-contents/import', { org: s.id, body: { requestId: randomUUID(), sourceId: orig.body.id } });
    expect(copy.status).toBe(200);
    const copyId = copy.body.body.match(/\/pub\/m\/([0-9a-f-]{36})/)[1];
    const [c] = await t.db.select().from(contentAssets).where(eq(contentAssets.id, copyId));
    expect(c!.orgId).toBe(s.id);
    expect(c!.storageKey).toBe(`orgs/${s.id}/content-assets/${copyId}`);

    // 원본 이미지 삭제: 저장소 실패면 남기고, 성공하면 원본 파일만 지운다
    await sup.owner.request('POST', '/api/org/contents', { org: sup.id, body: { requestId: randomUUID(), contentId: orig.body.id, expectedVersion: 2, title: '안내', body: '<p>이미지 없음</p>' } });
    files.failNextRemove = true;
    const fail = await sup.owner.request('POST', `/api/org/content-assets/${img.body.id}/delete`, { org: sup.id });
    expect(fail.status).toBe(503);
    expect((await pub(img.body.path, sup.owner.cookies)).status).toBe(200);
    expect((await sup.owner.request('POST', `/api/org/content-assets/${img.body.id}/delete`, { org: sup.id })).status).toBe(200);
    expect((await pub(img.body.path, sup.owner.cookies)).status).toBe(404);
    expect((await pub(`/pub/m/${copyId}`, s.owner.cookies)).status).toBe(200);
    // 다른 사업체 이미지는 지울 수 없다
    expect((await sup.owner.request('POST', `/api/org/content-assets/${copyId}/delete`, { org: sup.id })).status).toBe(404);
  });
});

describe('기존 DB 파일 이전과 정리', () => {
  it('DB(bytea) 파일을 올리고 해시를 대조해 키를 적고, --purge-db-bytes 때만 DB 바이트를 비운다', async () => {
    const s = await org('store', 'gmig');
    // 저장소를 쓰기 전의 행을 흉내 낸다
    const legacyId = randomUUID();
    await t.db.insert(contentAssets).values({ id: legacyId, orgId: s.id, name: 'old.png', mimeType: 'image/png', size: PNG.length, sha256: createHash('sha256').update(PNG.toString('base64')).digest('hex'), bytes: PNG, createdBy: s.owner.userId });
    const broken = randomUUID();
    await t.db.insert(contentAssets).values({ id: broken, orgId: s.id, name: 'bad.png', mimeType: 'image/png', size: PNG.length, sha256: 'deadbeef', bytes: PNG, createdBy: s.owner.userId });
    const c0 = await census(t.db);
    expect(c0.contentAssets.inDb).toBeGreaterThanOrEqual(2);

    const r1 = await migrate(t.db, files);
    expect(r1.contentAssets.failed.find((f) => f.id === broken)?.reason).toContain('해시');
    let [row] = await t.db.select().from(contentAssets).where(eq(contentAssets.id, legacyId));
    expect(row!.storageKey).toBe(`orgs/${s.id}/content-assets/${legacyId}`);
    expect(row!.bytes).not.toBeNull(); // 아직 남겨 둔다
    expect((await pub(`/pub/m/${legacyId}`, s.owner.cookies)).body.equals(PNG)).toBe(true);

    await migrate(t.db, files, { purgeDbBytes: true });
    [row] = await t.db.select().from(contentAssets).where(eq(contentAssets.id, legacyId));
    expect(row!.bytes).toBeNull();
    const [bad] = await t.db.select().from(contentAssets).where(eq(contentAssets.id, broken));
    expect(bad!.storageKey).toBeNull();
    expect(bad!.bytes).not.toBeNull();
    expect((await pub(`/pub/m/${legacyId}`, s.owner.cookies)).status).toBe(200);

    const v = await verify(t.db, files);
    expect(v.contentAssets.failed.find((f) => f.id === legacyId)).toBeUndefined();
    await t.db.delete(contentAssets).where(eq(contentAssets.id, broken));

    // 가리키는 행이 없는 파일
    await files.put('public', `orgs/${s.id}/content-assets/${randomUUID()}`, PNG, { contentType: 'image/png', metadata: {} });
    const o = await orphans(t.db, files);
    expect(o.orphans.length).toBeGreaterThanOrEqual(1);
    await orphans(t.db, files, { delete: true });
    expect((await orphans(t.db, files)).orphans).toEqual([]);
  });

  it('해지한 사업체는 접근이 막히고, 7일이 지나면 저장 파일을 지운다 (거래 기록은 남긴다)', async () => {
    const s = await org('store', 'gclose');
    const img = await s.owner.request('POST', '/api/org/content-assets', { org: s.id, body: { name: 'a.png', dataBase64: PNG.toString('base64') } });
    const d = await s.owner.request('POST', '/api/org/trade-documents', { org: s.id, body: { requestId: randomUUID(), document: { ...doc, documentNumber: `INV-${randomUUID().slice(0, 6)}` } } });
    await s.owner.request('POST', `/api/org/trade-documents/${d.body.id}/photos`, { org: s.id, body: { expectedVersion: d.body.version, dataBase64: PNG.toString('base64') } });
    expect((await files.list('private', `orgs/${s.id}/`)).length).toBe(1);

    expect((await s.owner.request('POST', `/api/admin/organizations/${s.id}/close`, { body: { reason: '시험 해지' } })).status).toBe(403);
    const closed = await admin.request('POST', `/api/admin/organizations/${s.id}/close`, { body: { reason: '시험 해지' } });
    expect(closed.status).toBe(200);
    expect(closed.body.status).toBe('closed');
    expect((await admin.request('POST', `/api/admin/organizations/${s.id}/reactivate`)).status).toBe(409);
    expect((await s.owner.request('GET', '/api/org/content-assets', { org: s.id })).status).toBe(403);

    // 유예 기간 안: 지우지 않는다
    expect((await purgeClosed(t.db, files)).purged.find((p) => p.orgId === s.id)).toBeUndefined();
    const later = new Date(Date.now() + 8 * 86400_000);
    const dry = await purgeClosed(t.db, files, { now: later, dryRun: true });
    expect(dry.purged.find((p) => p.orgId === s.id)?.objects).toBe(2);
    expect((await files.list('public', `orgs/${s.id}/`)).length).toBe(1);
    await purgeClosed(t.db, files, { now: later });
    expect(await files.list('private', `orgs/${s.id}/`)).toEqual([]);
    expect(await files.list('public', `orgs/${s.id}/`)).toEqual([]);
    expect((await pub(img.body.path)).status).toBe(404);
    const [o] = await t.db.select().from(organizations).where(eq(organizations.id, s.id));
    expect(o!.filesPurgedAt).not.toBeNull();
    // 두 번 돌려도 같은 사업체를 다시 처리하지 않는다
    expect((await purgeClosed(t.db, files, { now: later })).purged.find((p) => p.orgId === s.id)).toBeUndefined();
  });

  it('바뀐 거래장 사진은 30일 뒤 지우고(DB·저장소), 현재 사진은 남기며, 한 장당 교체는 10번까지다', async () => {
    const s = await org('store', 'grepl');
    const d = await s.owner.request('POST', '/api/org/trade-documents', { org: s.id, body: { requestId: randomUUID(), document: { documentType: 'purchase', sellerName: '예시 유통', issuedOn: '2026-12-01', documentNumber: `R-${randomUUID().slice(0, 6)}`, rows: [{ id: 'r1', productName: '수분크림', quantity: '1', unitPrice: '1000', amount: '1000' }] } } });
    let version = d.body.version as number;
    const up = async (body: Buffer) => {
      const r = await s.owner.request('POST', `/api/org/trade-documents/${d.body.id}/photos`, { org: s.id, body: { expectedVersion: version, page: 1, dataBase64: body.toString('base64') } });
      if (r.status < 300) version = r.body.version;
      return r;
    };
    for (let i = 0; i <= 10; i++) expect((await up(i % 2 ? PNG2 : PNG)).status).toBeLessThan(300);
    // 1번 장을 이미 10번 바꿨다 → 409 와 다음 할 일
    const over = await up(PNG);
    expect(over.status).toBe(409);
    expect(over.body.error.code).toBe('PHOTO_REPLACE_LIMIT');
    expect(over.body.error.nextAction).toBeTruthy();
    // 다른 장은 올릴 수 있다
    const other = await s.owner.request('POST', `/api/org/trade-documents/${d.body.id}/photos`, { org: s.id, body: { expectedVersion: version, dataBase64: PNG.toString('base64') } });
    expect(other.status).toBeLessThan(300);
    version = other.body.version;

    const rows = () => t.db.select().from(tradeDocumentPhotos).where(eq(tradeDocumentPhotos.documentId, d.body.id));
    expect((await rows()).length).toBe(12);
    expect((await files.list('private', `orgs/${s.id}/`)).length).toBe(12);
    // 한 행은 DB 에만 있는 옛 사진으로 바꿔 둔다 (저장소 이전 전 자료)
    const [old] = await t.db.select().from(tradeDocumentPhotos).where(and(eq(tradeDocumentPhotos.documentId, d.body.id), isNotNull(tradeDocumentPhotos.replacedAt))).limit(1);
    await files.remove('private', old!.storageKey!);
    await t.db.update(tradeDocumentPhotos).set({ storageKey: null, bytes: PNG }).where(eq(tradeDocumentPhotos.id, old!.id));

    // 30일 안: 지우지 않는다
    expect((await purgeReplacedPhotos(t.db, files, { now: new Date(Date.now() + 29 * 86400_000) })).purged).toBe(0);
    const later = new Date(Date.now() + 31 * 86400_000);
    // 저장소 설정 없이: DB 에만 있는 1장만 지우고, 저장소 파일이 있는 행은 남긴다
    const dbOnly = await purgeReplacedPhotos(t.db, null, { now: later });
    expect(dbOnly.purged).toBeGreaterThanOrEqual(1);
    expect((await rows()).length).toBe(11);
    expect(await t.db.select().from(tradeDocumentPhotos).where(eq(tradeDocumentPhotos.id, old!.id))).toEqual([]);
    // 저장소와 함께: 바뀐 나머지 9장을 지운다
    const dry = await purgeReplacedPhotos(t.db, files, { now: later, dryRun: true });
    expect(dry.dryRun).toBe(true);
    expect((await rows()).length).toBe(11);
    await purgeReplacedPhotos(t.db, files, { now: later });
    const left = await rows();
    expect(left.length).toBe(2);
    expect(left.every((p) => p.replacedAt === null)).toBe(true);
    expect((await files.list('private', `orgs/${s.id}/`)).length).toBe(2);
    // 현재 사진은 그대로 열린다
    const r = await t.app.inject({ method: 'GET', url: `/api/org/trade-documents/${d.body.id}/photos/1`, headers: { cookie: s.owner.cookies, 'x-org-id': s.id } });
    expect(r.statusCode).toBe(200);
    // 정리 후에는 다시 바꿀 수 있다
    expect((await up(PNG2)).status).toBeLessThan(300);
    expect((await t.db.select().from(tradeDocumentPhotos).where(and(eq(tradeDocumentPhotos.documentId, d.body.id), isNull(tradeDocumentPhotos.replacedAt)))).length).toBe(2);
  });
});
