import { supplierOrderQuery } from '@o4o-retail/shared';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { Readable } from 'node:stream';
import { audit } from '../audit.js';
import { contentAssets, tradeDocumentPhotos, tradeDocuments } from '../db/schema/index.js';
import { requireOrg, type OrgScope, type RequestContext } from '../http/context.js';
import { AppError } from '../http/errors.js';
import { ZIP_MAX_BYTES, ZIP_MAX_FILES, zipNamer, zipStream, type ZipEntry } from '../http/zip.js';
import { coopOrdersCsv } from './coop.js';
import { orderLines } from './ordering.js';
import { storeDataCsv } from './store-data.js';
import { orgFromQuery } from './content.js';
import { coopMembersCsv, coopNoticesCsv, contentsCsv, listingsCsv, offersCsv, tradeLedgerCsv } from './support.js';

/*
 * 자료 묶음 내려받기(계약 해지 자료 반환·평소 보관용).
 * 사업체 종류별 CSV 전부 + 원본 파일(매장 사진 거래장 사진, 콘텐츠 이미지)을 ZIP 하나로 준다.
 * 파일은 하나씩 읽어 바로 보내므로 서버 메모리에는 한 파일만 올라간다.
 */

const EXT: Record<string, string> = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'application/pdf': '.pdf' };
const ext = (mime: string) => EXT[mime] ?? '';
const BOM = '﻿';
const csv = (name: string, body: string): ZipEntry => ({ name, data: Buffer.from(BOM + body, 'utf8'), compress: true });

async function csvEntries(ctx: RequestContext, scope: OrgScope): Promise<ZipEntry[]> {
  const { db } = ctx;
  const allOrders = supplierOrderQuery.parse({});
  switch (scope.org.kind) {
    case 'store':
      return [
        csv('매장상품.csv', await listingsCsv(db, scope)),
        csv('사진거래장.csv', await tradeLedgerCsv(db, scope, {})),
        csv('발주내역.csv', await orderLines(db, { storeOrgId: scope.org.id }, allOrders)),
        csv('콘텐츠.csv', await contentsCsv(db, scope)),
        csv('판매기록.csv', await storeDataCsv(db, scope.org.id, 'sales')),
        csv('재고기록.csv', await storeDataCsv(db, scope.org.id, 'stock')),
      ];
    case 'supplier':
      return [
        csv('받은발주.csv', await orderLines(db, { supplierOrgId: scope.org.id }, allOrders)),
        csv('공급상품.csv', await offersCsv(db, scope)),
        csv('콘텐츠.csv', await contentsCsv(db, scope)),
      ];
    case 'cooperative':
      return [
        csv('참여매장.csv', await coopMembersCsv(db, scope)),
        csv('조합공지.csv', await coopNoticesCsv(db, scope)),
        // 협업체 조건으로 들어온 회원 매장 발주 집계(처음부터 오늘까지)
        ...(await Promise.all(
          (['product', 'store', 'supplier'] as const).map(async (by) =>
            csv(`발주집계-${{ product: '상품별', store: '매장별', supplier: '공급자별' }[by]}.csv`, await coopOrdersCsv(db, scope.org.id, { by, from: '2000-01-01' })),
          ),
        )),
      ];
  }
}

export function dataBundleRoutes(app: FastifyInstance, ctx: RequestContext) {
  const { db } = ctx;

  app.get('/api/org/data-bundle', async (request, reply) => {
    // 화면은 큰 파일을 메모리에 담지 않도록 링크(?org=)로 바로 내려받는다. 머리글 방식도 받는다
    const scope = (request.query as { org?: string } | undefined)?.org ? await orgFromQuery(ctx, request, 'contract.read') : await requireOrg(ctx, request, 'contract.read');
    const orgId = scope.org.id;

    const photos =
      scope.org.kind === 'store'
        ? await db
            .select({
              id: tradeDocumentPhotos.id,
              documentId: tradeDocumentPhotos.documentId,
              page: tradeDocumentPhotos.page,
              mimeType: tradeDocumentPhotos.mimeType,
              size: tradeDocumentPhotos.size,
              storageKey: tradeDocumentPhotos.storageKey,
              issuedOn: tradeDocuments.issuedOn,
              createdAt: tradeDocumentPhotos.createdAt,
            })
            .from(tradeDocumentPhotos)
            .innerJoin(tradeDocuments, eq(tradeDocuments.id, tradeDocumentPhotos.documentId))
            .where(and(eq(tradeDocumentPhotos.orgId, orgId), isNull(tradeDocumentPhotos.replacedAt)))
            .orderBy(asc(tradeDocumentPhotos.createdAt), asc(tradeDocumentPhotos.page))
        : [];
    const assets =
      scope.org.kind === 'cooperative'
        ? []
        : await db
            .select({ id: contentAssets.id, name: contentAssets.name, mimeType: contentAssets.mimeType, size: contentAssets.size, storageKey: contentAssets.storageKey, createdAt: contentAssets.createdAt })
            .from(contentAssets)
            .where(eq(contentAssets.orgId, orgId))
            .orderBy(asc(contentAssets.createdAt));

    const total = [...photos, ...assets].reduce((s, f) => s + f.size, 0);
    if (total > ZIP_MAX_BYTES - 50_000_000 || photos.length + assets.length > ZIP_MAX_FILES - 20)
      throw new AppError(413, 'BUNDLE_TOO_LARGE', '자료가 많아 한 번에 묶을 수 없습니다.', 'CSV 는 하나씩 내려받고, 사진 원본은 고객센터로 요청해 주세요.');

    const csvs = await csvEntries(ctx, scope);
    await audit(db, { actorUserId: scope.actor.userId, orgId, action: 'org.data_bundle', targetType: 'organization', targetId: orgId, detail: { photos: photos.length, assets: assets.length, bytes: total } });

    const name = zipNamer();
    const missing: string[] = [];
    // 바이트는 하나씩 가져온다(저장소 → 없으면 DB 열)
    const read = async (table: 'photo' | 'asset', id: string, storageKey: string | null) => {
      if (storageKey) return ctx.files ? ctx.files.get(table === 'photo' ? 'private' : 'public', storageKey) : null;
      const t = table === 'photo' ? tradeDocumentPhotos : contentAssets;
      const [row] = await db.select({ b: t.bytes }).from(t).where(and(eq(t.id, id), eq(t.orgId, orgId)));
      return row?.b ?? null;
    };
    async function* entries(): AsyncGenerator<ZipEntry> {
      yield* csvs;
      for (const p of photos) {
        const file = name('거래장사진', `${p.issuedOn ?? p.createdAt.toISOString().slice(0, 10)}_${p.documentId.slice(0, 8)}_${p.page}${ext(p.mimeType)}`);
        const data = await read('photo', p.id, p.storageKey);
        if (data) yield { name: file, data, modified: p.createdAt };
        else missing.push(file);
      }
      for (const a of assets) {
        const base = a.name.includes('.') ? a.name : `${a.name}${ext(a.mimeType)}`;
        const file = name('콘텐츠이미지', base);
        const data = await read('asset', a.id, a.storageKey);
        if (data) yield { name: file, data, modified: a.createdAt };
        else missing.push(file);
      }
      const lines = [
        `${scope.org.name} 자료 묶음`,
        `만든 때(UTC): ${new Date().toISOString()}`,
        '',
        'CSV 는 엑셀에서 바로 열 수 있습니다(UTF-8).',
        scope.org.kind === 'store' ? '거래장사진: 사진 거래장의 원본 사진(바꾼 뒤의 현재 사진). 이름 = 거래일_거래장번호앞8자리_쪽.' : '',
        scope.org.kind !== 'cooperative' ? '콘텐츠이미지: 자료함에 올린 이미지 원본.' : '',
        missing.length ? `\n저장소에서 찾지 못해 담지 못한 파일 ${missing.length}개:\n${missing.join('\n')}` : '',
      ].filter((l, i) => l !== '' || i === 2);
      yield { name: '읽어주세요.txt', data: Buffer.from(BOM + lines.join('\r\n'), 'utf8'), compress: true };
    }

    const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
    return reply
      .header('content-type', 'application/zip')
      .header('content-disposition', `attachment; filename="o4o-data-${today}.zip"; filename*=UTF-8''${encodeURIComponent(`${scope.org.name}-자료-${today}.zip`)}`)
      .header('cache-control', 'no-store')
      .send(Readable.from(zipStream(entries())));
  });
}

