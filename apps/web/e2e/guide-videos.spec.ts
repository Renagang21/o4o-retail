import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import react from '@vitejs/plugin-react';
import { build } from 'vite';

/*
 * 이용 가이드 영상 목록 부품(o4o-management #46) — **모의 화면 시험**.
 * 부품만 따로 빌드해(e2e/harness, 배포 웹에 들어가지 않음) 가상 출처에 띄우고, 서비스별로 다른 합성 자료를 넣어 본다.
 * 실제 DB 저장·서비스 DB 격리는 저장 연동(#46 결정 뒤)에서 통합 시험으로 따로 확인한다. 유튜브에는 실제로 접속하지 않는다.
 */
const HARNESS = fileURLToPath(new URL('./harness/guide-videos/', import.meta.url));
const ORIGIN = 'http://guide-harness.test';
const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
let out = '';

test.beforeAll(async () => {
  test.setTimeout(120_000);
  out = mkdtempSync(join(tmpdir(), 'guide-harness-'));
  await build({ root: HARNESS, base: './', configFile: false, logLevel: 'error', plugins: [react()], build: { outDir: out, emptyOutDir: true } });
});
test.afterAll(() => out && rmSync(out, { recursive: true, force: true }));

type Item = { id: string; title: string; url: string };
// 서비스별 합성 자료(가상 영상 ID). 두 서비스 자료는 서로 다르다
const retail: Item[] = [
  { id: 'r1', title: '[시험] O4O Retail 매장 시작하기', url: 'https://www.youtube.com/watch?v=RetailAAA01' },
  { id: 'r2', title: '[시험] O4O Retail 발주 보내기', url: 'https://youtu.be/RetailBBB02?si=share' },
  { id: 'rx1', title: '[시험] 채널 주소(안 보여야 함)', url: 'https://www.youtube.com/@o4o-sample' },
  { id: 'rx2', title: '[시험] 재생목록 전용(안 보여야 함)', url: 'https://www.youtube.com/playlist?list=PL1234567890' },
];
const retailtok: Item[] = [{ id: 't1', title: '[시험] retailtok 무료 매장 둘러보기', url: 'https://m.youtube.com/watch?v=TokCCCC0003&t=5s' }];

async function open(page: Page) {
  await page.route(`${ORIGIN}/**`, (r) => {
    const path = new URL(r.request().url()).pathname.replace(/^\//, '') || 'index.html';
    try {
      return r.fulfill({ body: readFileSync(join(out, path)), contentType: types[extname(path)] ?? 'application/octet-stream' });
    } catch {
      return r.fulfill({ status: 404, body: '' });
    }
  });
  // 재생 칸은 유튜브(nocookie)에 실제로 접속하지 않고 빈 문서로 대신한다
  const embeds: string[] = [];
  await page.route('https://www.youtube-nocookie.com/**', (r) => (embeds.push(r.request().url()), r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>player</title>' })));
  await page.route(/youtube\.com|youtu\.be|googlevideo/, (r) => r.abort());
  await page.goto(`${ORIGIN}/index.html`);
  await expect(page.locator('body[data-ready="1"]')).toBeAttached();
  return embeds;
}
const render = (page: Page, service: string, items: Item[]) => page.evaluate(([s, i]) => (window as unknown as { renderGuide: (s: string, i: Item[]) => void }).renderGuide(s, i), [service, items] as const);

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

for (const [service, items, other, size] of [
  ['O4O Retail', retail, retailtok, 'retail'],
  ['retailtok', retailtok, retail, 'retailtok'],
] as const) {
  test(`영상 가이드 목록 부품: ${service} 자료만 보이고 재생 칸은 자동재생 없음 (PC·휴대폰, 모의 화면)`, async ({ page }) => {
    const embeds = await open(page);
    await render(page, service, [...items]);
    const list = page.getByRole('list', { name: '영상 가이드 목록' });
    const valid = items.filter((x) => !x.title.includes('안 보여야'));
    await expect(list.getByRole('listitem')).toHaveCount(valid.length);
    for (const x of valid) await expect(list.getByRole('heading', { name: x.title })).toBeVisible();
    // 잘못된 주소(채널·재생목록 전용)와 다른 서비스 자료는 없다
    await expect(page.getByText('안 보여야 함')).toHaveCount(0);
    for (const x of other) await expect(page.getByText(x.title)).toHaveCount(0);
    // 재생 칸: youtube-nocookie, 자동재생·소리 끔·반복 없음. 링크는 다시 만든 시청 주소
    const frames = list.locator('iframe');
    for (let i = 0; i < valid.length; i++) {
      const src = (await frames.nth(i).getAttribute('src'))!;
      expect(src).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\/[A-Za-z0-9_-]{11}\?rel=0&playsinline=1$/);
      expect(src).not.toMatch(/autoplay|mute|loop/);
      expect(await frames.nth(i).getAttribute('allow')).not.toContain('autoplay');
    }
    await expect(list.getByRole('link', { name: 'YouTube에서 보기' }).first()).toHaveAttribute('href', /^https:\/\/www\.youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}$/);
    await expect.poll(() => embeds.length).toBeGreaterThan(0);

    for (const [name, width, height] of [['pc', 1280, 900], ['phone', 390, 844]] as const) {
      await page.setViewportSize({ width, height });
      await noSideScroll(page);
      const box = await frames.first().boundingBox();
      expect(Math.abs(box!.width / box!.height - 16 / 9)).toBeLessThan(0.05);
      if (process.env.E2E_CAPTURE_DIR) await page.screenshot({ path: `${process.env.E2E_CAPTURE_DIR}/guide-videos-${size}-${name}.png`, fullPage: true });
    }
  });
}

test('영상 가이드 목록 부품: 빈 목록 안내·교체·목록 제외 (모의 화면)', async ({ page }) => {
  await open(page);
  await render(page, 'O4O Retail', []);
  await expect(page.getByRole('status')).toHaveText('아직 등록된 영상 가이드가 없습니다.');
  await expect(page.getByRole('list', { name: '영상 가이드 목록' })).toHaveCount(0);
  // 잘못된 주소만 있으면 빈 목록과 같다
  await render(page, 'O4O Retail', retail.filter((x) => x.id.startsWith('rx')));
  await expect(page.getByRole('status')).toBeVisible();

  await render(page, 'O4O Retail', retail.slice(0, 2));
  const list = page.getByRole('list', { name: '영상 가이드 목록' });
  await expect(list.locator('iframe').first()).toHaveAttribute('src', /embed\/RetailAAA01\?/);
  // 교체: 같은 항목의 제목·주소를 바꾸면 그 칸이 새 영상으로
  await render(page, 'O4O Retail', [{ ...retail[0]!, title: '[시험] O4O Retail 매장 시작하기(새 판)', url: 'https://youtu.be/RetailNEW09' }, retail[1]!]);
  await expect(list.getByRole('heading', { name: '[시험] O4O Retail 매장 시작하기(새 판)' })).toBeVisible();
  await expect(list.locator('iframe').first()).toHaveAttribute('src', /embed\/RetailNEW09\?/);
  await expect(page.locator('iframe[src*="RetailAAA01"]')).toHaveCount(0);
  // 목록 제외: 게시 안 함으로 빠진 항목은 보이지 않는다
  await render(page, 'O4O Retail', [retail[1]!]);
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await expect(page.getByText('매장 시작하기')).toHaveCount(0);
});
