import { expect, request, test, type APIRequestContext } from '@playwright/test';
import { ADMIN, BASE, activeOrg, openWork, signIn, signUp } from './helpers';

/*
 * 처음 시작하기·ChatGPT 연결 안내·PC 연결 점검·매뉴얼(WO-O4O-RETAIL-USER-ONBOARDING-AND-CONNECTION-V1)
 *  - 일반 회원: 사업 참여·AI 연결 안내, 해당 없음은 서버에 저장되어 다시 열어도 그대로
 *  - 매장 경영자: 사업체 안내·첫 업무, 사업체 홈 카드 접기는 새로 고쳐도 유지
 *  - ChatGPT 안내: 공개 전에는 앱 목록에서 찾을 수 있다고 하지 않는다, 확인 못 한 연결을 정상이라 하지 않는다
 *  - 매장 PC: 연결 점검(연결 PC 없음 안내)·매뉴얼 등록(민감정보는 저장 단추가 막힘)
 */
let admin: APIRequestContext;
test.beforeAll(async () => {
  admin = await request.newContext({ baseURL: BASE });
  await signIn(admin, ADMIN.email, ADMIN.password);
});
test.afterAll(async () => {
  await admin.dispose();
});

test('일반 회원: 처음 시작하기와 공개 전 ChatGPT 안내', async ({ page }) => {
  await signUp(page.request, 'ob-member');
  await page.goto('/my');
  const summary = page.getByRole('region', { name: '처음 시작하기 요약' });
  await expect(summary).toBeVisible();
  await summary.getByRole('link', { name: '안내 보기' }).click();
  await expect(page).toHaveURL(/\/my\/start$/);
  const mine = page.getByRole('region', { name: '내 계정 안내' });
  await expect(mine.getByText('사업 참여(매장·공급자·협업체)')).toBeVisible();
  await expect(mine.locator('.start-item').first().getByText('시작 전')).toBeVisible();
  // 해당 없음 → 서버 저장(새로 고쳐도 유지) → 다시 안내 받기
  await mine.locator('.start-item', { hasText: '사업 참여' }).getByRole('button', { name: '해당 없음' }).click();
  await expect(mine.locator('.start-item', { hasText: '사업 참여' }).getByText('해당 없음')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('region', { name: '내 계정 안내' }).locator('.start-item', { hasText: '사업 참여' }).getByRole('button', { name: '다시 안내 받기' })).toBeVisible();

  // ChatGPT: 공개 전(시험 서버에는 앱 주소 없음) 안내, 계정 미연결
  const gpt = page.getByRole('region', { name: 'ChatGPT 연결' });
  await expect(gpt.getByText('ChatGPT 앱 심사·공개 전')).toBeVisible();
  await expect(gpt.getByText('아직 ChatGPT 앱 목록에서 찾을 수 없습니다', { exact: false })).toBeVisible();
  await expect(gpt.getByText('O4O 계정 미연결')).toBeVisible();
  await expect(gpt.getByRole('link', { name: 'ChatGPT 에서 O4O Retail 열기' })).toHaveCount(0);
  // 시험 연결은 접혀 있다
  await expect(gpt.getByText('공개 전 시험 연결(개발자 모드, 시험용)')).toBeVisible();
  await expect(gpt.locator('details code.copy')).toBeHidden();
});

test('매장 경영자: 사업체 안내·첫 업무, 사업체 홈 카드 접기 유지, PC 점검과 매뉴얼', async ({ page }) => {
  await signUp(page.request, 'ob-owner');
  const store = await activeOrg(page.request, admin, 'store', '시작 안내 매장');
  await page.goto('/my/start');
  const card = page.getByRole('region', { name: '시작 안내 매장 처음 해 둘 일' });
  await expect(card.getByText('사업체 정보 적기')).toBeVisible();
  await expect(card.getByText('PC 업무 프로그램 매뉴얼 등록')).toBeVisible();
  await expect(card.getByText('발주 초안 만들기')).toBeVisible();
  await expect(card.getByText('ChatGPT 에게: “지난달 많이 팔린 상품으로 발주 초안 만들어 줘”')).toBeVisible();

  // 사업체 홈: 처음 해 둘 일 카드 → 접기 → 새로 고쳐도 다시 뜨지 않는다
  await page.goto(`/?org=${store}`);
  const home = page.getByRole('region', { name: '첫 사용 안내' });
  await expect(home).toBeVisible();
  await expect(page.getByText('ChatGPT 로 업무 묻기')).toBeVisible();
  await home.getByRole('button', { name: '접기' }).click();
  await expect(home).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: '처리할 일' })).toBeVisible();
  await expect(page.getByRole('region', { name: '첫 사용 안내' })).toHaveCount(0);

  // 매장 PC: 연결 점검(연결 PC 없음) + 매뉴얼 등록
  await openWork(page, '매장 PC');
  await expect(page.getByRole('heading', { name: '연결 점검' })).toBeVisible();
  await expect(page.getByText('연결한 PC 가 없습니다. PC 연결은 선택입니다.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: '매뉴얼 등록' }).click();
  await page.getByLabel('프로그램 이름').fill('포스 프로그램');
  await page.getByLabel('제목').fill('하루 마감');
  await page.getByLabel('내용').fill('관리자 비밀번호: abcd1234');
  await expect(page.getByText('넣지 않을 정보가 있습니다', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: '저장' })).toBeDisabled();
  await page.getByLabel('내용').fill('1. 마감 버튼을 누릅니다.\n2. 매출 엑셀을 내보냅니다.');
  await page.getByRole('button', { name: '저장' }).click();
  await expect(page.getByRole('dialog')).toContainText('매출 엑셀을 내보냅니다');
  await page.getByRole('dialog').getByRole('button', { name: '닫기' }).click();
  await expect(page.getByRole('cell', { name: '하루 마감' })).toBeVisible();

  // 처음 시작하기에 반영
  await page.goto('/my/start');
  await expect(page.getByRole('region', { name: '시작 안내 매장 처음 해 둘 일' }).locator('.start-item', { hasText: 'PC 업무 프로그램 매뉴얼' }).getByText('완료')).toBeVisible();
});
