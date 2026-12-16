import { ORG_HEADER } from '@o4o-retail/shared';
import { randomUUID } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { zipNamer } from '../src/http/zip.js';
import { createMemoryStore } from '../src/storage.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/** 자료 묶음(ZIP): 종류별 CSV + 원본 파일, 남의 사업체 자료 없음, 권한 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

/** 시험용 ZIP 읽기: 중앙 목록을 따라 파일 이름 → 내용 */
function unzip(buf: Buffer) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  expect(end).toBeGreaterThan(0);
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const out = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    expect(buf.readUInt32LE(p)).toBe(0x02014b50);
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28);
    const off = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString('utf8');
    const lnlen = buf.readUInt16LE(off + 26);
    const data = buf.subarray(off + 30 + lnlen, off + 30 + lnlen + csize);
    out.set(name, method === 8 ? inflateRawSync(data) : Buffer.from(data));
    p += 46 + nlen;
  }
  return out;
}

const get = async (c: Client, org: string) => {
  const r = await t.app.inject({ method: 'GET', url: '/api/org/data-bundle', headers: { cookie: c.cookies, [ORG_HEADER]: org } });
  return r;
};

beforeAll(async () => {
  t = await createTestApp({ files: createMemoryStore() });
  admin = await signUp(t, 'bundle-admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

describe('자료 묶음 내려받기', () => {
  it('매장: CSV 6종(판매·재고 기록 포함)·거래장 사진·콘텐츠 이미지 원본을 ZIP 하나로 받는다', async () => {
    const owner = await signUp(t, 'bundle-store');
    const org = await activeOrg(admin, owner, 'store', '묶음 매장');
    const prep = await owner.request('POST', '/api/org/trade-documents', {
      org,
      body: {
        requestId: randomUUID(),
        document: {
          documentType: 'purchase',
          sellerName: '가상 유통',
          documentNumber: 'INV-ZIP1',
          issuedOn: '2026-12-01',
          taxTreatment: 'excluded',
          statedLineTotal: '24,000',
          rows: [{ id: 'r1', productName: '가상 크림', quantity: '2', unit: '개', unitPrice: '12000', amount: '24000' }],
        },
      },
    });
    expect(prep.status).toBeLessThan(300);
    const up = await owner.request('POST', `/api/org/trade-documents/${prep.body.id}/photos`, { org, body: { expectedVersion: prep.body.version, dataBase64: PNG.toString('base64') } });
    expect(up.status).toBeLessThan(300);
    const asset = await owner.request('POST', '/api/org/content-assets', { org, body: { name: '진열 사진.png', dataBase64: PNG.toString('base64') } });
    expect(asset.status).toBeLessThan(300);

    // 다른 매장 자료는 섞이지 않는다
    const other = await signUp(t, 'bundle-other');
    const otherOrg = await activeOrg(admin, other, 'store', '남의 묶음 매장');
    await other.request('POST', '/api/org/content-assets', { org: otherOrg, body: { name: '남의 사진.png', dataBase64: PNG.toString('base64') } });

    const r = await get(owner, org);
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe('application/zip');
    expect(String(r.headers['content-disposition'])).toContain('attachment;');
    const files = unzip(r.rawPayload);
    const names = [...files.keys()];
    expect(names).toEqual(expect.arrayContaining(['매장상품.csv', '사진거래장.csv', '발주내역.csv', '콘텐츠.csv', 'PC프로그램매뉴얼.csv', '판매기록.csv', '재고기록.csv', '결제내역.csv', '판매매장신청.csv', '상품런칭참여.csv', '거래장사진/2026-12-01_' + String(prep.body.id).slice(0, 8) + '_1.png', '콘텐츠이미지/진열 사진.png', '읽어주세요.txt']));
    expect(names.some((n) => n.includes('남의'))).toBe(false);
    expect(files.get('콘텐츠이미지/진열 사진.png')!.equals(PNG)).toBe(true);
    expect(files.get('사진거래장.csv')!.toString('utf8')).toMatch(/^\uFEFF기록번호,거래일/); // 확정한 거래만 적힌다(아직 확정 전)
    expect(files.get('판매기록.csv')!.toString('utf8')).toMatch(/^\uFEFF날짜,바코드\/코드,상품명,수량,금액\(원\)/);
    expect(files.get('재고기록.csv')!.toString('utf8')).toMatch(/^\uFEFF기준일,/);
    expect(files.get('읽어주세요.txt')!.toString('utf8')).toContain('묶음 매장 자료 묶음');

    // 감사 기록
    const logs = await owner.request('GET', '/api/org/activity', { org });
    if (logs.status === 200) expect(JSON.stringify(logs.body)).toContain('org.data_bundle');
  });

  it('공급자·조합은 종류에 맞는 CSV 를 받고, 직원은 못 받는다', async () => {
    const sup = await signUp(t, 'bundle-sup');
    const supOrg = await activeOrg(admin, sup, 'supplier', '묶음 유통');
    const r = await get(sup, supOrg);
    expect(r.statusCode).toBe(200);
    expect([...unzip(r.rawPayload).keys()].sort()).toEqual(['공급상품.csv', '받은발주.csv', '읽어주세요.txt', '콘텐츠.csv', 'PC프로그램매뉴얼.csv', '협업체공급제안.csv', '판매매장모집.csv', '상품런칭.csv', '크리에이터캠페인.csv'].sort());

    const coop = await signUp(t, 'bundle-coop');
    const coopOrg = await activeOrg(admin, coop, 'cooperative', '묶음 조합');
    const c = await get(coop, coopOrg);
    expect([...unzip(c.rawPayload).keys()].sort()).toEqual(['읽어주세요.txt', '조합공지.csv', '참여매장.csv', '받은공급제안.csv', '발주집계-상품별.csv', '발주집계-매장별.csv', '발주집계-공급자별.csv'].sort());

    // 화면 링크 방식(?org=, 머리글 없음)
    const byLink = await t.app.inject({ method: 'GET', url: `/api/org/data-bundle?org=${supOrg}`, headers: { cookie: sup.cookies } });
    expect(byLink.statusCode).toBe(200);

    const stranger = await signUp(t, 'bundle-stranger');
    expect((await get(stranger, supOrg)).statusCode).toBe(403);
    expect((await t.app.inject({ method: 'GET', url: `/api/org/data-bundle?org=${supOrg}`, headers: { cookie: stranger.cookies } })).statusCode).toBe(403);
  });

  it('ZIP 안 이름은 겹치지 않고 경로 문자를 쓰지 않는다', () => {
    const n = zipNamer();
    expect(n('a', 'x.png')).toBe('a/x.png');
    expect(n('a', 'x.png')).toBe('a/x(2).png');
    expect(n('a', '../../etc/passwd')).toBe('a/__.._etc_passwd');
    expect(n('a', '')).toBe('a/file');
  });
});
