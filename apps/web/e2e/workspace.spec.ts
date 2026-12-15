import { expect, request, test, type APIRequestContext } from '@playwright/test';
import { ADMIN, BASE, activeOrg, call, signIn, signUp } from './helpers';

/*
 * 사업체 업무 화면 재배치(WO-O4O-RETAIL-WORKSPACE-ARCHITECTURE-V2 PR-B):
 * 위쪽 업무 영역 → 세부 항목 → 기존 업무 화면, 오른쪽 ‘매장 관리’ 보조 메뉴, 역할별 메뉴, 옛 주소 호환.
 */
let admin: APIRequestContext;
test.beforeAll(async () => {
  admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
});
test.afterAll(async () => {
  await admin.dispose();
});

const STORE_AREAS = ['매장 홈', '상품·거래', '매장 콘텐츠', '매장 운영·활용', '사업 협력', 'AI·업무 자동화'];

test('매장: 6개 업무 영역과 오른쪽 매장 관리, 홈 바로 가기, 직원은 권한 있는 항목만', async ({ page, browser }) => {
  await signUp(page.request, 'ws-own');
  const store = await activeOrg(page.request, admin, 'store', '영역시험 매장');
  await page.goto(`/?org=${store}`);

  const areas = page.getByRole('tablist', { name: '업무 영역' });
  await expect(areas.getByRole('tab')).toHaveText(STORE_AREAS, { useInnerText: true });
  await expect(areas.getByRole('tab', { name: '매장 홈' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: '처리할 일' })).toBeVisible();
  await expect(page.locator('.side')).toHaveCount(0);

  await page.getByRole('button', { name: '⚙ 매장 관리 ▾' }).click();
  await expect(page.getByRole('menu', { name: '매장 관리' }).getByRole('menuitem')).toHaveText(['사업체 정보', '구성원', '활동 기록', '구독·결제', '계약·해지']);
  await page.getByRole('menuitem', { name: '구성원' }).click();
  await expect(page.getByRole('tablist', { name: '매장 관리' }).getByRole('tab', { name: '구성원' })).toHaveAttribute('aria-selected', 'true');

  // 홈의 업무 바로 가기 → 그 영역의 항목, 주소에 남는다
  await areas.getByRole('tab', { name: '매장 홈' }).click();
  await page.getByRole('region', { name: '업무 바로 가기' }).getByRole('button', { name: '거래장' }).click();
  await expect(page.getByRole('tablist', { name: '상품·거래 세부 업무' }).getByRole('tab')).toHaveText(['취급상품', '엑셀로 추가', '발주', '거래장', '판매·재고'], { useInnerText: true });
  await expect(page.getByRole('tab', { name: '거래장' })).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(/area=trade&item=ledger/);
  await page.reload();
  await expect(page.getByRole('tab', { name: '거래장' })).toHaveAttribute('aria-selected', 'true');

  // 콘텐츠·공개 채널의 안쪽 탭은 항목 줄로 올라왔다
  await areas.getByRole('tab', { name: '매장 운영·활용' }).click();
  await expect(page.getByRole('tablist', { name: '매장 운영·활용 세부 업무' }).getByRole('tab')).toHaveText(['QR', 'TV·태블릿 화면', '직원 호출', '고객 문의', '홈페이지'], { useInnerText: true });
  await areas.getByRole('tab', { name: '매장 콘텐츠' }).click();
  await expect(page.getByRole('tablist', { name: '매장 콘텐츠 세부 업무' }).getByRole('tab')).toHaveText(['우리 자료함', '공급자 자료 가져오기'], { useInnerText: true });

  // 직원: 관리 메뉴 없음, 상품·거래는 취급상품·발주만
  const staffCtx = await browser.newContext();
  const staff = await staffCtx.newPage();
  const s = await signUp(staff.request, 'ws-staff');
  const inv = await call<{ token: string }>(page.request, 'POST', '/api/org/invitations', { org: store, body: { email: s.email, role: 'staff' } });
  const acc = await call<{ membershipId: string }>(staff.request, 'POST', '/api/invitations/accept', { body: { token: inv.token } });
  await call(page.request, 'POST', `/api/org/members/${acc.membershipId}/approve`, { org: store });
  await staff.goto(`/?org=${store}`);
  await expect(staff.getByRole('button', { name: /관리 ▾/ })).toHaveCount(0);
  await staff.getByRole('tablist', { name: '업무 영역' }).getByRole('tab', { name: '상품·거래' }).click();
  await expect(staff.getByRole('tablist', { name: '상품·거래 세부 업무' }).getByRole('tab')).toHaveText(['취급상품', '발주'], { useInnerText: true });
  await staff.getByRole('tablist', { name: '업무 영역' }).getByRole('tab', { name: '매장 콘텐츠' }).click();
  await expect(staff.getByRole('tablist', { name: '매장 콘텐츠 세부 업무' }).getByRole('tab')).toHaveText(['우리 자료함'], { useInnerText: true });
  // 권한 밖 항목을 주소로 열어도 홈으로(서버도 거절한다)
  await staff.goto(`/?org=${store}&item=billing`);
  await expect(staff.getByRole('tab', { name: '매장 홈' })).toHaveAttribute('aria-selected', 'true');
  await staffCtx.close();
});

test('옛 주소(?tab=)·영역 주소(?area=)는 새 업무 위치로 연다', async ({ page }) => {
  await signUp(page.request, 'ws-old');
  const store = await activeOrg(page.request, admin, 'store', '옛주소시험 매장');
  await page.goto(`/?org=${store}&tab=orders`);
  await expect(page.getByRole('tablist', { name: '업무 영역' }).getByRole('tab', { name: '상품·거래' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: '발주', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(/area=trade&item=orders/);
  expect(page.url()).not.toContain('tab=');
  await page.goto(`/?org=${store}&tab=members`);
  await expect(page.getByRole('tablist', { name: '매장 관리' }).getByRole('tab', { name: '구성원' })).toHaveAttribute('aria-selected', 'true');
  await page.goto(`/?org=${store}&area=channel`);
  await expect(page.getByRole('tab', { name: 'QR', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.goto(`/?org=${store}&tab=channels`);
  await expect(page.getByRole('tab', { name: 'QR', exact: true })).toHaveAttribute('aria-selected', 'true');
});

test('여러 협업체에 참여한 매장도 업무 화면은 하나: 사업 협력 › 협업체에 모두 보인다', async ({ page }) => {
  await signUp(page.request, 'ws-mc');
  const store = await activeOrg(page.request, admin, 'store', '복수참여 매장');
  const coops: string[] = [];
  for (const name of ['복수참여 조합 A', '복수참여 조합 B']) {
    const r = await request.newContext({ baseURL: BASE });
    await signUp(r, 'ws-coop');
    const org = await activeOrg(r, admin, 'cooperative', name);
    await call(page.request, 'POST', '/api/org/cooperatives', { org: store, body: { cooperativeOrgId: org } });
    await call(r, 'POST', `/api/org/cooperative-members/${store}/approve`, { org });
    coops.push(org);
    await r.dispose();
  }
  await page.goto(`/?org=${store}`);
  await expect(page.getByRole('tablist', { name: '업무 영역' }).getByRole('tab')).toHaveText(STORE_AREAS, { useInnerText: true });
  await page.getByRole('tablist', { name: '업무 영역' }).getByRole('tab', { name: '사업 협력' }).click();
  await expect(page.getByRole('tab', { name: '협업체', exact: true })).toHaveAttribute('aria-selected', 'true');
  for (const name of ['복수참여 조합 A', '복수참여 조합 B']) await expect(page.getByText(name).first()).toBeVisible();
});

test('공급자·협업체도 같은 틀: 영역과 관리 보조 메뉴가 업무 특성에 맞다', async ({ page }) => {
  await signUp(page.request, 'ws-sup');
  const sup = await activeOrg(page.request, admin, 'supplier', '영역시험 공급');
  const coop = await activeOrg(page.request, admin, 'cooperative', '영역시험 조합');
  await page.goto(`/?org=${sup}`);
  await expect(page.getByRole('tablist', { name: '업무 영역' }).getByRole('tab')).toHaveText(['공급자 홈', '상품·주문', '콘텐츠', '사업 협력', 'AI·업무 자동화'], { useInnerText: true });
  await expect(page.getByRole('button', { name: '⚙ 공급자 관리 ▾' })).toBeVisible();
  await page.goto(`/?org=${coop}`);
  await expect(page.getByRole('tablist', { name: '업무 영역' }).getByRole('tab')).toHaveText(['협업체 홈', '공급·발주', '회원 매장', '자료·공지', 'AI 업무'], { useInnerText: true });
  await expect(page.getByRole('button', { name: '⚙ 협업체 관리 ▾' })).toBeVisible();
  // 제공 기능에서 공지·자료를 끄면 그 메뉴가 사라진다(저장 즉시, 대표자 결정 8-1)
  const subTabs = () => page.getByRole('tablist', { name: /세부 업무/ }).getByRole('tab');
  await page.getByRole('tablist', { name: '업무 영역' }).getByRole('tab', { name: '자료·공지', exact: true }).click();
  await expect(subTabs()).toHaveText(['자료', '공지', '협업체 소개'], { useInnerText: true });
  await subTabs().filter({ hasText: '협업체 소개' }).click();
  await page.getByLabel('공개 주소').fill(`ws-coop-${Date.now() % 1_000_000}`);
  await page.getByLabel('조합 소개').fill('영역시험 조합 소개');
  await page.getByRole('checkbox', { name: '공지', exact: true }).uncheck();
  await page.getByRole('checkbox', { name: '자료 공유', exact: true }).uncheck();
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(subTabs()).toHaveText(['협업체 소개'], { useInnerText: true });
});
