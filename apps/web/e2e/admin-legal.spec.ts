import { expect, test } from '@playwright/test';
import { policyEnactedOn } from '@o4o-retail/shared';
import { ADMIN, call, signIn } from './helpers';

/*
 * 관리자 약관 기본 목록(o4o-management #47, O4O Retail): 지금 적용 중인 약관 4건(같은 원문의 역할별 사업 참여 약관은 한 행),
 * 제정일 2026-12-18(서비스 시작 전 최종본), 실제 시행·게시일은 판의 값. 판별 관리·초안은 '모든 판'에서, 이력은 원문 상세에서.
 * 시험 DB 의 가상 약관만 쓴다.
 */
type Row = { id: string; kind: string; audience: string; phase: string; publishedAt: string | null; effectiveDate: string; version: number };

test('현행 약관 4건·제정일·역할별 이력, 초안은 모든 판에서 (PC·휴대폰)', async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page.request, ADMIN.email, ADMIN.password);
  const today = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  const part = '# 사업 참여 약관\n\n매장, 공급자, 협업체 및 크리에이터의 참여 기준입니다.';
  const wanted = [
    { kind: 'terms', audience: 'all', title: '이용약관', content: '# 이용약관\n\n제1조 목적을 정합니다.' },
    { kind: 'privacy', audience: 'all', title: '개인정보처리방침', content: '# 개인정보처리방침\n\n수집 항목을 정합니다.' },
    { kind: 'refund', audience: 'all', title: '해지·환불 정책', content: '# 해지·환불 정책\n\n환불 기준을 정합니다.' },
    ...['store', 'supplier', 'cooperative', 'creator'].map((audience) => ({ kind: 'participation', audience, title: '사업 참여 약관', content: part })),
  ];
  const existing = await call<Row[]>(page.request, 'GET', '/api/admin/policies');
  for (const w of wanted) {
    if (existing.some((r) => r.kind === w.kind && r.audience === w.audience && r.phase === 'current')) continue;
    const d = await call<{ id: string }>(page.request, 'POST', '/api/admin/policies', { body: { ...w, effectiveDate: today, changeType: 'initial', changeReason: '', comparison: '' } });
    await call(page.request, 'POST', `/api/admin/policies/${d.id}/publish`);
  }
  // 이용약관 개정 초안(기본 목록에는 없다)
  await call(page.request, 'POST', '/api/admin/policies', { body: { kind: 'terms', audience: 'all', title: '이용약관', content: '# 이용약관\n\n개정 초안 본문입니다.', effectiveDate: '2099-01-01', changeType: 'minor', changeReason: '문구 정리', comparison: '' } });
  const rows = await call<Row[]>(page.request, 'GET', '/api/admin/policies');
  const current = rows.filter((r) => r.phase === 'current');
  const enacted = policyEnactedOn(current.find((r) => r.kind === 'terms')!, 'o4o-retail');

  await page.goto('/admin/legal');
  await expect(page.getByRole('tab', { name: '현행 약관' })).toHaveAttribute('aria-selected', 'true');
  const table = page.getByRole('table', { name: '현행 약관' });
  await expect(table.getByRole('row')).toHaveCount(5); // 머리 줄 + 4건
  for (const name of ['이용약관', '개인정보처리방침', '해지·환불 정책', '사업 참여 약관']) await expect(table.getByRole('button', { name, exact: true })).toBeVisible();
  await expect(table).toContainText('같은 원문 4개 판');
  await expect(table.getByRole('row', { name: /이용약관/ })).toContainText(enacted!);
  await expect(table.getByRole('row', { name: /이용약관/ })).toContainText(current.find((r) => r.kind === 'terms')!.effectiveDate);
  await expect(table).not.toContainText('개정 초안');

  for (const [size, width, height] of [['pc', 1280, 900], ['phone', 390, 844]] as const) {
    await page.setViewportSize({ width, height });
    if (process.env.E2E_CAPTURE_DIR) await page.screenshot({ path: `${process.env.E2E_CAPTURE_DIR}/admin-legal-current-${size}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1280, height: 900 });

  // 사업 참여 약관 상세: 원문 + 판 이력(대상별 실제 시행·게시일·동의)
  await table.getByRole('button', { name: '사업 참여 약관', exact: true }).click();
  const doc = page.getByRole('region', { name: '약관 원문' });
  await expect(doc).toContainText('매장, 공급자, 협업체 및 크리에이터의 참여 기준입니다.');
  await expect(doc).toContainText(`제정일 ${enacted}`);
  const history = doc.getByRole('table', { name: '사업 참여 약관 판 이력' });
  for (const a of ['매장', '공급자', '협업체', '크리에이터']) await expect(history).toContainText(a);
  await expect(history.getByText('같은 원문').first()).toBeVisible();
  await history.getByRole('button', { name: /^공급자 제\d+판$/ }).click();
  await expect(doc.getByRole('heading', { name: /사업 참여 약관 · 공급자 제\d+판/ })).toBeVisible();
  if (process.env.E2E_CAPTURE_DIR) {
    for (const [size, width, height] of [['pc', 1280, 900], ['phone', 390, 844]] as const) {
      await page.setViewportSize({ width, height });
      await doc.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${process.env.E2E_CAPTURE_DIR}/admin-legal-detail-${size}.png`, fullPage: true });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
  }
  await doc.getByRole('button', { name: '닫기' }).click();

  // 모든 판: 대상별 판과 초안 관리(게시·고치기·삭제)는 그대로
  await page.getByRole('tab', { name: /모든 판/ }).click();
  await expect(page).toHaveURL(/legal\.view=all/);
  const all = page.getByRole('table', { name: '약관 판' });
  await expect(all.getByRole('row', { name: /초안/ }).first()).toBeVisible();
  await expect(all.getByRole('button', { name: /사업 참여 약관 · 크리에이터 제\d+판/ })).toBeVisible();
  await expect(all.getByRole('row')).toHaveCount(rows.length + 1);
  // 주소로 다시 열어도 그 보기
  await page.reload();
  await expect(page.getByRole('tab', { name: /모든 판/ })).toHaveAttribute('aria-selected', 'true');
});
