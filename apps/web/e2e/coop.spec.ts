import { expect, request, test, type APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { ADMIN, BASE, activeOrg, call, signIn, signUp, supplierWithOffers, openWork } from './helpers';

/**
 * 협동조합·조합 공급 조건·커뮤니티 화면 시험.
 * 공급자: 조합 검색 → 여러 곳 선택(쪽을 넘겨도 유지) → 상품 가격 입력 → 확인 → 일괄 등록, 조합별 결과.
 * 조합 승인 → 회원 매장 발주 화면에서 조합 조건을 골라 보낸다. 커뮤니티 글·댓글.
 */

let admin: APIRequestContext;
const features = { notices: true, activities: true, materials: true, community: true, recruitments: true, supply: true };
const tag = randomUUID().slice(0, 6);

async function coop(name: string, slug: string) {
  const r = await request.newContext({ baseURL: BASE });
  await signUp(r, `co-${slug}`);
  const org = await activeOrg(r, admin, 'cooperative', name);
  await call(r, 'POST', '/api/org/coop-profile', {
    org,
    body: { slug, intro: `${name} 소개`, industry: 'beauty', region: '부산', eligibility: '화장품 매장', policyText: '월례회', features, published: true },
  });
  return { r, org };
}

test.beforeAll(async () => {
  admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
});
test.afterAll(async () => {
  await admin.dispose();
});

test('공급자가 조합 여러 곳을 골라 한 번에 제안하고, 승인되면 회원 매장이 조합 조건으로 발주한다', async ({ page, browser }) => {
  // 검색 결과가 두 쪽(20곳 + 1곳)이 되도록 조합 21곳
  const coops: { r: APIRequestContext; org: string }[] = [];
  for (let i = 0; i < 21; i++) coops.push(await coop(`${tag} 조합 ${String(i).padStart(2, '0')}`, `${tag}-c${i}`));

  await signUp(page.request, 'e2e-cs');
  const supOrg = await activeOrg(page.request, admin, 'supplier', `${tag} 공급`);
  const [cream] = await supplierWithOffers(page.request, admin, supOrg, `cs${tag}`);

  await page.goto(`/?org=${supOrg}`);
  await openWork(page, '협업체 공급 제안');
  await page.getByLabel('조합 검색어').fill(tag);
  await page.getByRole('button', { name: '찾기' }).click();
  await expect(page.getByText('21곳 · 1/2쪽')).toBeVisible();
  await page.getByLabel(`${tag} 조합 00 선택`).check();
  await page.getByRole('button', { name: '다음 쪽' }).click();
  await page.getByLabel(`${tag} 조합 20 선택`).check();
  await page.getByRole('button', { name: '이전 쪽' }).click();
  await expect(page.getByLabel(`${tag} 조합 00 선택`)).toBeChecked();
  await expect(page.getByText('고른 조합 2곳')).toBeVisible();
  // 고른 목록에서 하나 빼고 다시 넣기
  await page.getByLabel(`${tag} 조합 20 빼기`).click();
  await expect(page.getByText('고른 조합 1곳')).toBeVisible();
  await page.getByRole('button', { name: '다음 쪽' }).click();
  await page.getByLabel(`${tag} 조합 20 선택`).check();

  await page.getByLabel(`cs${tag} 수분크림 조합 공급가`).fill('1200');
  await page.getByLabel('공통 최소 주문').fill('0');
  await page.getByLabel('공통 배송비').fill('3000');
  await page.getByRole('button', { name: '2곳에 1개 상품 제안 확인' }).click();
  await expect(page.getByRole('cell', { name: /배송비 3,000원/ }).first()).toBeVisible();
  await page.getByRole('button', { name: '2곳에 등록' }).click();
  await expect(page.locator('.note[role=status]')).toContainText('2곳 등록');
  await expect(page.getByText('검토 대기').first()).toBeVisible();

  // 조합 00 승인(API), 매장 가입
  const c0 = coops[0]!;
  const [proposal] = await call<{ id: string }[]>(c0.r, 'GET', '/api/org/coop-proposals?status=pending', { org: c0.org });
  await call(c0.r, 'POST', `/api/org/coop-proposals/${proposal!.id}/approve`, { org: c0.org, body: {} });

  const storeCtx = await browser.newContext();
  const store = await storeCtx.newPage();
  await signUp(store.request, 'e2e-cst');
  const storeOrg = await activeOrg(store.request, admin, 'store', `${tag} 매장`);
  await store.goto(`/?org=${storeOrg}`);
  await openWork(store, '협업체');
  await store.getByLabel('조합 검색어').fill(`${tag} 조합 00`);
  await store.getByRole('button', { name: '찾기' }).click();
  await store.getByRole('button', { name: `${tag} 조합 00 소개 보기` }).click();
  await expect(store.getByText('가입기준 (1판)')).toBeVisible();
  await store.getByRole('checkbox', { name: /읽고 동의합니다/ }).check();
  await store.getByRole('button', { name: '동의하고 신청' }).click();
  await expect(store.getByText('결정 대기')).toBeVisible();
  await call(c0.r, 'POST', `/api/org/cooperative-members/${storeOrg}/approve`, { org: c0.org });

  await call(store.request, 'POST', '/api/org/orders', { org: storeOrg, body: { requestId: randomUUID(), supplierOrgId: supOrg, items: [{ productId: cream, quantity: 2 }] } });
  await openWork(store, '발주');
  await store.getByRole('button', { name: new RegExp(`${tag} 공급`) }).first().click();
  await store.getByRole('radio', { name: new RegExp(`${tag} 조합 00`) }).check();
  await store.getByRole('button', { name: '공급자에게 보내기' }).click();
  await expect(store.locator('.detail').getByText(`${tag} 조합 00 조합 조건`)).toBeVisible();
  await expect(store.locator('.detail').getByText('합계 2,400원 (보낼 때 공급가로 고정) + 배송비 3,000원')).toBeVisible();
  await storeCtx.close();
  for (const c of coops) await c.r.dispose();
});

test('커뮤니티: 공개 포럼에 글을 쓰고 댓글을 단다', async ({ page }) => {
  await call(admin, 'POST', '/api/admin/community/forums', { body: { slug: `talk-${tag}`, name: `${tag} 자유게시판`, kind: 'open', description: '' } });
  await signUp(page.request, 'e2e-cm');
  await page.goto('/?go=community');
  await page.getByRole('button', { name: `${tag} 자유게시판` }).click();
  await page.getByRole('button', { name: '글쓰기' }).click();
  await page.getByLabel('글 제목').fill('첫 글입니다');
  await page.getByLabel('글 내용').fill('<b>굵게</b> 안 됩니다');
  await page.getByRole('button', { name: '올리기' }).click();
  await expect(page.getByRole('heading', { name: '첫 글입니다' })).toBeVisible();
  await expect(page.getByText('<b>굵게</b> 안 됩니다')).toBeVisible();
  await page.getByLabel('댓글').fill('환영합니다');
  await page.getByRole('button', { name: '댓글 달기' }).click();
  await expect(page.getByText('환영합니다')).toBeVisible();
  await expect(page.getByRole('heading', { name: '댓글 1' })).toBeVisible();

  // 다른 회원이 신고: 브라우저 기본 창 대신 화면 대화상자. 사유 2자 미만이면 신고 버튼이 눌리지 않고, 취소하면 보내지 않는다
  const other = await page.context().browser()!.newContext({ baseURL: BASE });
  const op = await other.newPage();
  await signUp(op.request, 'e2e-cm2');
  await op.goto('/?go=community');
  await op.getByRole('button', { name: `${tag} 자유게시판` }).click();
  await op.getByRole('button', { name: '첫 글입니다' }).click();
  await op.getByRole('button', { name: '신고' }).first().click();
  const dlg = op.getByRole('dialog');
  await expect(dlg).toContainText('이 글을 운영자에게 신고합니다.');
  await expect(dlg.getByRole('button', { name: '신고' })).toBeDisabled();
  await dlg.getByRole('button', { name: '취소' }).click();
  await expect(dlg).toHaveCount(0);
  await op.getByRole('button', { name: '신고' }).first().click();
  await dlg.getByLabel(/신고 사유/).fill('광고 글입니다');
  await dlg.getByRole('button', { name: '신고' }).click();
  await expect(op.getByRole('dialog')).toContainText('신고를 접수했습니다');
  await op.getByRole('dialog').getByRole('button', { name: '확인' }).click();
  await expect(op.getByRole('dialog')).toHaveCount(0);
  await other.close();
});

test('매장이 기본 틀로 홈페이지 초안을 만들고, 미리보기로 확인한 뒤 게시하고, 되돌린다', async ({ page }) => {
  await signUp(page.request, 'e2e-site');
  const store = await activeOrg(page.request, admin, 'store', `${tag} 홈페이지 매장`);
  const slug = `site-${tag}`;
  await call(page.request, 'POST', '/api/org/site', { org: store, body: { slug, title: `${tag} 가게`, intro: '동네 가게입니다', enabled: true } });

  await page.goto(`/?org=${store}`);
  await openWork(page, '홈페이지');
  await expect(page.getByText('게시 전(기본 모양으로 보임)')).toBeVisible();
  await page.getByRole('button', { name: '동네 가게' }).click();
  await page.getByLabel('페이지 HTML').fill('<h1>{{store.name}}</h1><p>새 디자인 첫 판</p><script>alert(1)</script>');
  await page.getByRole('button', { name: '초안 저장' }).click();
  await expect(page.getByText('첫 페이지: <script>')).toBeVisible();
  await expect(page.frameLocator('iframe[title="홈페이지 미리보기"]').getByText('새 디자인 첫 판')).toBeVisible();

  // 확인 표시 없이는 게시할 수 없다
  const publish = page.getByRole('button', { name: '게시', exact: true });
  await expect(publish).toBeDisabled();
  await page.getByLabel(/미리보기로 확인했고/).check();
  await publish.click();
  await page.getByRole('dialog').getByRole('button', { name: '게시' }).click();
  await expect(page.getByText(/^게시 \d/)).toBeVisible();
  let pub = await page.request.get(`/pub/h/${slug}`);
  expect(await pub.text()).toContain('새 디자인 첫 판');
  expect((await page.request.get(`/pub/h/${slug}/products`)).status()).toBe(200);

  // 두 번째 판을 게시하고 직전 게시본으로 되돌린다
  await page.getByLabel('페이지 HTML').fill('<p>둘째 판</p>');
  await page.getByRole('button', { name: '초안 저장' }).click();
  await page.getByLabel(/미리보기로 확인했고/).check();
  await page.getByRole('button', { name: '게시', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '게시' }).click();
  await expect(page.getByRole('button', { name: '직전 게시본으로 되돌리기' })).toBeVisible();
  expect(await (await page.request.get(`/pub/h/${slug}`)).text()).toContain('둘째 판');
  // 매장·조합 공개 페이지는 자체 브랜드: O4O 파비콘을 쓰지 않는다(WO-O4O-RETAIL-BRAND-ASSET-APPLICATION-V1)
  expect(await (await page.request.get(`/pub/h/${slug}`)).text()).toContain('<link rel="icon" href="data:,">');
  await page.getByRole('button', { name: '직전 게시본으로 되돌리기' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '되돌리기' }).click();
  await expect.poll(async () => (await page.request.get(`/pub/h/${slug}`)).text()).toContain('새 디자인 첫 판');
  pub = await page.request.get('/sitemap.xml');
  expect(await pub.text()).toContain(`/pub/h/${slug}/products`);
});
