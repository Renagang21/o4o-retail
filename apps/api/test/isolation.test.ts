import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMemoryStore } from '../src/storage.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 사업체 간 자료 격리 통합 시험 (스마트상점 신청 근거).
 * 매장 A 의 자료(주문·거래장·사진·콘텐츠·이미지·QR·PC 업무·절차 실행·AI 실행 기록)를
 * 매장 B 사람이 ① A 의 사업체 ID 를 헤더에 넣어도(구성원 아님 → 403), ② 자기 사업체 범위로 A 의 자료 ID 를 넣어도(404)
 * 보거나 바꿀 수 없음을 한 번에 확인한다. 파일 저장소는 실제 GCS 대신 메모리 저장소를 쓴다(같은 코드 경로).
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

beforeAll(async () => {
  t = await createTestApp({ files: createMemoryStore() });
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

describe('사업체 간 자료 격리', () => {
  it('다른 매장의 업무 자료는 헤더·ID 어느 쪽으로도 보거나 바꿀 수 없다', async () => {
    const a = await signUp(t, 'iso-a');
    const b = await signUp(t, 'iso-b');
    const A = await activeOrg(admin, a, 'store', '격리 A 매장');
    const B = await activeOrg(admin, b, 'store', '격리 B 매장');

    // A 의 자료 만들기
    const product = await a.request('POST', '/api/org/products', { org: A, body: { name: '격리 시험 상품', barcode: '8800000000107' } });
    await a.request('POST', '/api/org/listings', { org: A, body: { productId: product.body.id, priceWon: 1000 } });
    const order = await a.request('POST', '/api/org/orders', { org: A, body: { requestId: randomUUID(), items: [{ productId: product.body.id, quantity: 1 }] } });
    const doc = await a.request('POST', '/api/org/trade-documents', {
      org: A,
      body: {
        requestId: randomUUID(),
        document: { documentType: 'purchase', sellerName: '예시 유통', issuedOn: '2026-12-01', rows: [{ id: 'r1', productName: '수분크림', quantity: '1', unitPrice: '1000', amount: '1000' }] },
      },
    });
    expect(doc.status).toBeLessThan(300);
    const photo = await a.request('POST', `/api/org/trade-documents/${doc.body.id}/photos`, { org: A, body: { expectedVersion: doc.body.version, dataBase64: PNG.toString('base64') } });
    expect(photo.status).toBeLessThan(300);
    const asset = await a.request('POST', '/api/org/content-assets', { org: A, body: { name: 'a.png', dataBase64: PNG.toString('base64') } });
    const content = await a.request('POST', '/api/org/contents', { org: A, body: { requestId: randomUUID(), title: 'A 안내', body: `<p>A 매장</p><img src="${asset.body.path}">` } });
    expect(content.status).toBeLessThan(300);
    const qr = await a.request('POST', '/api/org/qr-codes', { org: A, body: { label: '계산대', targetType: 'content', contentId: content.body.id } });
    const pcJob = await a.request('POST', '/api/org/pc/pairing-codes', { org: A });
    expect(pcJob.status).toBe(200);

    // ① B 가 A 의 사업체 ID 를 헤더에 넣는다 → 구성원이 아니라 403
    const viaHeader: [string, string][] = [
      ['GET', '/api/org/orders'],
      ['GET', `/api/org/orders/${order.body.id}`],
      ['GET', '/api/org/trade-documents'],
      ['GET', `/api/org/trade-documents/${doc.body.id}`],
      ['GET', `/api/org/trade-documents/${doc.body.id}/photos/1`],
      ['GET', '/api/org/trade-documents/stats?from=2026-11-01&to=2026-12-31'],
      ['GET', '/api/org/contents'],
      ['GET', `/api/org/contents/${content.body.id}`],
      ['GET', `/api/org/contents/${content.body.id}/preview`],
      ['GET', '/api/org/qr-codes'],
      ['GET', `/api/org/qr-codes/${qr.body.id}/svg`],
      ['GET', '/api/org/pc'],
      ['GET', '/api/org/pc/jobs'],
      ['GET', '/api/org/pc/runs'],
      ['GET', '/api/org/ai'],
      ['POST', `/api/org/content-assets/${asset.body.id}/delete`],
      ['POST', `/api/org/contents/${content.body.id}/delete`],
      ['POST', `/api/org/trade-documents/${doc.body.id}/delete`],
      ['POST', '/api/org/pc/pairing-codes'],
    ];
    for (const [method, url] of viaHeader) {
      const r = await b.request(method as 'GET', url, { org: A });
      expect([url, r.status]).toEqual([url, 403]);
    }

    // ② B 가 자기 사업체 범위로 A 의 자료 ID 를 넣는다 → 없음(404) 또는 거부
    const viaId: [string, string, unknown?][] = [
      ['GET', `/api/org/orders/${order.body.id}`],
      ['GET', `/api/org/trade-documents/${doc.body.id}`],
      ['GET', `/api/org/trade-documents/${doc.body.id}/photos/1`],
      ['GET', `/api/org/contents/${content.body.id}`],
      ['GET', `/api/org/contents/${content.body.id}/preview`],
      ['GET', `/api/org/contents/${content.body.id}/pop`],
      ['GET', `/api/org/qr-codes/${qr.body.id}/svg`],
      ['POST', `/api/org/qr-codes/${qr.body.id}`, { label: '바꿈' }],
      ['POST', `/api/org/content-assets/${asset.body.id}/delete`],
      ['POST', `/api/org/contents/${content.body.id}/delete`],
      ['POST', `/api/org/contents/${content.body.id}/status`, { status: 'archived' }],
      ['POST', `/api/org/trade-documents/${doc.body.id}/delete`],
    ];
    for (const [method, url, body] of viaId) {
      const r = await b.request(method as 'GET', url, { org: B, body });
      expect([url, r.status >= 400 && r.status < 500 && r.status !== 401]).toEqual([url, true]);
      expect([url, r.status]).not.toEqual([url, 200]);
    }

    // A 의 자료는 그대로다
    expect((await a.request('GET', `/api/org/trade-documents/${doc.body.id}`, { org: A })).status).toBe(200);
    expect((await a.request('GET', `/api/org/contents/${content.body.id}`, { org: A })).status).toBe(200);
    // (사진 원본은 바이너리라 ledger 시험에서 본인 조회를 확인한다)
    // B 의 목록에는 A 의 자료가 섞이지 않는다
    expect((await b.request('GET', '/api/org/trade-documents', { org: B })).body.items ?? []).toEqual([]);
    expect(JSON.stringify((await b.request('GET', '/api/org/contents', { org: B })).body)).not.toContain(content.body.id);
  });

  it('같은 매장 직원도 경영자료(거래장)·다른 사람의 PC 업무는 볼 수 없다', async () => {
    const owner = await signUp(t, 'iso-owner');
    const org = await activeOrg(admin, owner, 'store', '격리 직원 매장');
    const staff = await signUp(t, 'iso-staff');
    const inv = await owner.request('POST', '/api/org/invitations', { org, body: { email: staff.email, role: 'staff' } });
    const acc = await staff.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } });
    await owner.request('POST', `/api/org/members/${acc.body.membershipId}/approve`, { org });
    expect((await staff.request('GET', '/api/org/trade-documents', { org })).status).toBe(403);
    expect((await staff.request('GET', '/api/org/trade-documents/stats?from=2026-11-01&to=2026-12-31', { org })).status).toBe(403);
    // PC: 직원은 자기 PC 만, 경영자가 연결한 PC 에는 업무를 보낼 수 없다
    const code = await owner.request('POST', '/api/org/pc/pairing-codes', { org });
    const pair = await t.app.inject({ method: 'POST', url: '/api/pc-agent/pair', payload: { code: code.body.code, name: '경영자 PC', platform: 'windows', agentVersion: '0.2.0' } });
    const deviceId = pair.json().deviceId as string;
    expect((await staff.request('POST', '/api/org/pc/jobs', { org, body: { requestId: randomUUID(), kind: 'system.info', deviceId } })).status).toBe(404);
    const ownerJob = await owner.request('POST', '/api/org/pc/jobs', { org, body: { requestId: randomUUID(), kind: 'system.info' } });
    expect((await staff.request('GET', `/api/org/pc/jobs/${ownerJob.body.id}`, { org })).status).toBe(404);
    expect((await staff.request('GET', '/api/org/pc/jobs', { org })).body).toEqual([]);
  });
});
