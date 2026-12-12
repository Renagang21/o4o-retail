import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedReviewEnvironment, type ReviewSeedResult } from '../src/scripts/review-seed.js';
import { siteInfo } from '../src/http/spaces.js';
import { loadEnv } from '../src/env.js';
import { createTestApp } from './helpers.js';

/**
 * 운영과 같은 주소 설정(대표 주소와 공개 주소가 다름)에서 심사 환경 만들기.
 * 서버 안 요청(app.inject)에 호스트가 없으면 호스트별 요청 나누기가 404 로 막는다(운영 작업에서 가입 404 로 실패했던 것).
 */
type App = Awaited<ReturnType<typeof createTestApp>>;
let t: App;
let seeded: ReviewSeedResult;
const APEX = 'https://retail.example.test';
const PUB = 'https://pub.retail.example.test';

beforeAll(async () => {
  const env = { WEB_ORIGINS: APEX, BETTER_AUTH_URL: APEX, PUBLIC_ORIGIN: PUB, SPACES_ENABLED: 'false' };
  t = await createTestApp({ env });
  // 심사 환경 작업(main)과 같은 방법으로 대표·공개 주소를 정한다
  const site = siteInfo(loadEnv({ ...env, NODE_ENV: 'test', DATABASE_URL: 'postgres://x@localhost/x', BETTER_AUTH_SECRET: 'x'.repeat(32) }));
  expect(site.apex).toBe(APEX);
  expect(site.publicOrigin).toBe(PUB);
  seeded = await seedReviewEnvironment(t.app, t.db, {
    reviewerEmail: `hosts-${randomUUID().slice(0, 8)}@example.test`,
    reviewerPassword: randomBytes(18).toString('base64url'),
    origin: site.apex,
    publicOrigin: site.publicOrigin,
    internalDomain: 'example.test',
  });
}, 120_000);

afterAll(async () => {
  await t.app.close();
});

describe('심사 환경: 대표·공개 주소가 나뉜 운영 설정', () => {
  it('가입부터 직원 호출(공개 주소)까지 모두 만들어진다', () => {
    expect(seeded.orgs.store).toBeTruthy();
    expect(seeded.counts).toBeTruthy();
  });

  it('호스트 없는 서버 안 요청은 여전히 막힌다(호스트 나누기가 켜져 있음을 확인)', async () => {
    const res = await t.app.inject({ method: 'POST', url: '/api/auth/sign-up/email', headers: { origin: APEX }, payload: { email: 'x@example.test', password: 'x'.repeat(16), name: 'x' } });
    expect(res.statusCode).toBe(404);
  });
});
