import type { FastifyInstance } from 'fastify';
import { requireOrg, type RequestContext } from '../http/context.js';
import { sendCsv } from '../http/csv.js';
import { contentsCsv, coopMembersCsv, coopNoticesCsv, dateRange, listingsCsv, offersCsv, tradeLedgerCsv } from './csv.js';

/**
 * 내 자료 CSV 하나씩 내려받기. 자료 묶음 ZIP 은 data-bundle.ts, 묶음 구성은 registry.ts.
 * 업무 규칙이 있는 CSV(발주·판매 자료·협업체 발주 집계)는 각 모듈이 경로를 가진다.
 */
export function exportRoutes(app: FastifyInstance, ctx: RequestContext) {
  const { db } = ctx;
  app.get('/api/org/listings/export', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'listings.read');
    return sendCsv(reply, 'listings.csv', await listingsCsv(db, scope));
  });
  app.get('/api/org/trade-documents/export', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'ledger.read');
    return sendCsv(reply, 'trade-ledger.csv', await tradeLedgerCsv(db, scope, dateRange.parse(request.query)));
  });
  app.get('/api/org/offers/export', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'offers.read');
    return sendCsv(reply, 'supplier-offers.csv', await offersCsv(db, scope));
  });
  app.get('/api/org/contents/export', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'content.read');
    return sendCsv(reply, 'contents.csv', await contentsCsv(db, scope));
  });
  app.get('/api/org/cooperative-members/export', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'cooperatives.decide');
    return sendCsv(reply, 'cooperative-members.csv', await coopMembersCsv(db, scope));
  });
  app.get('/api/org/cooperative-notices/export', async (request, reply) => {
    const scope = await requireOrg(ctx, request, 'coop_notices.manage');
    return sendCsv(reply, 'cooperative-notices.csv', await coopNoticesCsv(db, scope));
  });
}
