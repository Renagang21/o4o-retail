import { randomUUID } from 'node:crypto';
import { mkdtemp, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fillPcDateText } from '@o4o-retail/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLogs, pcProcedureRuns } from '../src/db/schema/index.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 사용자 지시형 절차 재사용(o4o-management #37·#39): 날짜 자리 표시, 막힌 단계 다시 하기·다음 단계부터 이어 하기,
 * 이번 실행에서 만든 파일인지 확인 후 판매 가져오기. 실제 연결 프로그램·가상 CSV. 정기·무인 실행은 없다.
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;
let server: string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let agent: any;

const kstDay = (offset = 0) => new Date(Date.now() + 9 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
  server = await t.app.listen({ port: 0, host: '127.0.0.1' });
  process.env.O4O_AGENT_HOME = await mkdtemp(join(tmpdir(), 'o4o-agent-reuse-'));
  agent = await import(/* @vite-ignore */ new URL('../../pc-agent/agent.mjs', import.meta.url).href);
});
afterAll(async () => {
  await t.app.close();
});

async function setup(label: string) {
  const owner = await signUp(t, `${label}-owner`);
  const org = await activeOrg(admin, owner, 'store', `가상 ${label} 상회`);
  const code = await owner.request('POST', '/api/org/pc/pairing-codes', { org });
  await agent.pair({ server, code: code.body.code, name: `${label} PC` });
  const credential = (await agent.loadConnections()).find((c: { server: string }) => c.server === new URL(server).origin)!.credential as string;
  const dir = await mkdtemp(join(tmpdir(), `o4o-${label}-`));
  const config = { ...(await agent.loadConfig()), server, folders: { POS: dir } };
  await agent.pollOnce(config, credential); // 폴더 별칭·업무 목록 알림
  const drain = async () => {
    for (let i = 0; i < 8; i++) if (!(await agent.pollOnce(config, credential)).job) break;
  };
  const save = (name: string, steps: unknown[]) => owner.request('POST', '/api/org/pc/procedures', { org, body: { name, steps } });
  const run = async (procId: string) => (await owner.request('POST', `/api/org/pc/procedures/${procId}/run`, { org, body: { requestId: randomUUID() } })).body;
  const getRun = async (id: string) => (await owner.request('GET', `/api/org/pc/runs/${id}`, { org })).body;
  const resume = (id: string, from: string) => owner.request('POST', `/api/org/pc/runs/${id}/resume`, { org, body: { from } });
  return { owner, org, dir, drain, save, run, getRun, resume };
}

describe('날짜 자리 표시', () => {
  it('한국 시간 기준으로 오늘·어제·이번 달·지난달 날짜를 채우고 형식을 따른다', () => {
    const at = new Date('2026-12-31T15:30:00Z'); // 한국 2027-01-01 00:30
    expect(fillPcDateText('{오늘}', at)).toBe('2027-01-01');
    expect(fillPcDateText('{어제}', at)).toBe('2026-12-31');
    expect(fillPcDateText('{이번 달 첫날 YYYYMMDD}', at)).toBe('20270101');
    expect(fillPcDateText('{지난달 첫날}~{지난달 끝날 YYYY.MM.DD}', at)).toBe('2026-12-01~2026.12.31');
    const leap = new Date('2028-03-10T03:00:00Z');
    expect(fillPcDateText('매출_{지난달 끝날 YYMMDD}.csv', leap)).toBe('매출_280229.csv');
    expect(fillPcDateText('{지난달 첫날 MM-DD}', new Date('2026-01-15T00:00:00Z'))).toBe('12-01');
    // 모르는 말·형식은 그대로 둔다
    expect(fillPcDateText('{내일} {어제 HH} {어제}x', at)).toBe('{내일} {어제 HH} 2026-12-31x');
  });

  it('절차를 실행할 때 그날 날짜로 바뀌어 실행 사본에 남고, 저장한 절차는 자리 표시 그대로다', async () => {
    const s = await setup('dates');
    const yesterday = kstDay(-1).replace(/-/g, '');
    await writeFile(join(s.dir, `판매_${yesterday}.csv`), '날짜,상품명,수량\n2026-12-01,가상 상품,2\n');
    const p = await s.save('어제 판매 읽기', [{ kind: 'excel.read', input: { folder: 'POS', file: '판매_{어제 YYYYMMDD}.csv' } }]);
    expect(p.status).toBe(200);
    const r = await s.run(p.body.id);
    expect(r.steps[0].input.file).toBe(`판매_${yesterday}.csv`);
    await s.drain();
    const done = await s.getRun(r.id);
    expect(done.status).toBe('completed');
    expect(done.steps[0].job.result).toMatchObject({ file: `판매_${yesterday}.csv`, totalRows: 1 });
    const list = await s.owner.request('GET', '/api/org/pc/procedures', { org: s.org });
    expect(list.body.find((x: { id: string }) => x.id === p.body.id).steps[0].input.file).toBe('판매_{어제 YYYYMMDD}.csv');
  });
});

describe('멈춘 절차 이어 하기', () => {
  it('막힌 단계를 다시 하거나, 사람이 처리한 뒤 다음 단계부터 이어 가고, 기록을 남긴다', async () => {
    const s = await setup('resume');
    const p = await s.save('파일 읽고 목록 보기', [
      { kind: 'excel.read', input: { folder: 'POS', file: '내보내기.csv' } },
      { kind: 'files.list', input: { folder: 'POS' } },
    ]);

    // 1) 파일이 아직 없어 첫 단계에서 멈춘다 → PC 에서 파일을 저장한 뒤 '이 단계 다시 하기'
    const r1 = await s.run(p.body.id);
    await s.drain();
    const stopped = await s.getRun(r1.id);
    expect(stopped).toMatchObject({ status: 'failed', currentStep: 0, resumable: true });
    expect(stopped.steps[1].job).toBeNull();
    expect(stopped.nextAction).toContain('이어 할 수 있습니다');
    // 진행 중·완료된 실행은 이어 하지 않는다(아래에서 확인), 모르는 방식은 거절
    expect((await s.resume(r1.id, 'skip')).status).toBe(400);
    await writeFile(join(s.dir, '내보내기.csv'), '날짜,상품명,수량\n2026-12-01,가상 상품,1\n');
    const retried = await s.resume(r1.id, 'retry');
    expect(retried.body).toMatchObject({ status: 'running', currentStep: 0 });
    expect(retried.body.steps[0].job.status).toBe('queued');
    expect((await s.resume(r1.id, 'retry')).status).toBe(409);
    await s.drain();
    const done1 = await s.getRun(r1.id);
    expect(done1.status).toBe('completed');
    expect(done1.steps.map((x: { job: { status: string } }) => x.job.status)).toEqual(['completed', 'completed']);
    expect((await s.resume(r1.id, 'next')).status).toBe(409);

    // 2) 막힌 단계를 사람이 PC 에서 직접 끝냈다 → '다음 단계부터 이어 하기'
    const p2 = await s.save('없는 파일 다음 목록', [
      { kind: 'excel.read', input: { folder: 'POS', file: '없음.csv' } },
      { kind: 'files.list', input: { folder: 'POS' } },
    ]);
    const r2 = await s.run(p2.body.id);
    await s.drain();
    expect((await s.getRun(r2.id)).status).toBe('failed');
    const next = await s.resume(r2.id, 'next');
    expect(next.body).toMatchObject({ status: 'running', currentStep: 1 });
    await s.drain();
    const done2 = await s.getRun(r2.id);
    expect(done2.status).toBe('completed');
    expect(done2.steps.map((x: { job: { status: string } }) => x.job.status)).toEqual(['failed', 'completed']);

    // 3) 마지막 단계에서 멈췄으면 '다음 단계부터'는 실행을 끝낸다
    const p3 = await s.save('마지막에 멈춤', [{ kind: 'excel.read', input: { folder: 'POS', file: '없음2.csv' } }]);
    const r3 = await s.run(p3.body.id);
    await s.drain();
    expect((await s.resume(r3.id, 'next')).body).toMatchObject({ status: 'completed', resumable: false });

    // 4) 멈춘 지 하루가 지나면 이어 하지 않고 처음부터 다시 실행한다(날짜 자리 표시가 그날 기준)
    const r4 = await s.run(p2.body.id);
    await s.drain();
    await t.db.update(pcProcedureRuns).set({ finishedAt: new Date(Date.now() - 25 * 3_600_000) }).where(eq(pcProcedureRuns.id, r4.id));
    expect((await s.getRun(r4.id)).resumable).toBe(false);
    expect((await s.resume(r4.id, 'retry')).body.error.code).toBe('PC_RUN_RESUME_EXPIRED');

    // 5) 다른 사업체·다른 사람은 이어 할 수 없다
    const other = await setup('resume-other');
    expect((await other.resume(r2.id, 'next')).status).toBe(404);

    const logs = await t.db.select().from(auditLogs).where(eq(auditLogs.action, 'pc_run.resume'));
    expect(logs.filter((l) => l.targetId === r1.id)[0]?.detail).toMatchObject({ from: 'retry', step: 0, previous: 'failed' });
    expect(logs.some((l) => l.targetId === r2.id)).toBe(true);
  });
});

describe('이번 실행에서 만든 파일만 판매 기록으로', () => {
  it('화면 조작 뒤 읽은 파일이 실행 전 것이면 저장하지 않고, 새로 저장된 파일이면 가져온다', async () => {
    const s = await setup('fresh');
    await s.owner.request('POST', '/api/org/store-data/settings', { org: s.org, body: { enabled: true, collectAmount: false } });
    const d = kstDay(-1);
    const file = join(s.dir, '판매.csv');
    await writeFile(file, `날짜,상품명,수량\n${d},지난달 상품,9\n`);
    const old = new Date(Date.now() - 2 * 86_400_000);
    await utimes(file, old, old); // 지난번에 내보낸 파일

    // 내보내기(웹 열기로 대신하는 확인 단계) → 읽기. 이 시험 PC 에서 브라우저가 없어 첫 단계가 막히면 사람이 처리한 것으로 이어 간다
    const p = await s.save('POS 내보내고 읽기', [
      { kind: 'web.open', input: { url: 'https://example.com/export' } },
      { kind: 'excel.read', input: { folder: 'POS', file: '판매.csv' } },
    ]);
    const go = async () => {
      const r = await s.run(p.body.id);
      expect(r.status).toBe('waiting_for_user'); // 위험 단계가 있어 사람이 확인해야 시작
      await s.owner.request('POST', `/api/org/pc/runs/${r.id}/confirm`, { org: s.org });
      await s.drain();
      if ((await s.getRun(r.id)).status === 'failed') {
        await s.resume(r.id, 'next');
        await s.drain();
      }
      const done = await s.getRun(r.id);
      expect(done.status).toBe('completed');
      return done.steps[1].job as { id: string; result: { rows: string[][]; modifiedAt: string } };
    };
    const importFrom = (j: { id: string; result: { rows: string[][] } }) =>
      s.owner.request('POST', '/api/org/store-data/import', {
        org: s.org,
        body: { kind: 'sales', fileName: '판매.csv', pcJobId: j.id, from: d, to: d, rows: j.result.rows.map(([day, name, qty]) => ({ day, name, qty: Number(qty) })) },
      });

    const stale = await go();
    expect(Date.parse(stale.result.modifiedAt)).toBeLessThan(Date.now() - 86_400_000);
    expect((await s.owner.request('GET', `/api/org/pc/jobs/${stale.id}`, { org: s.org })).body.sourceStale).toBe(true);
    const rejected = await importFrom(stale);
    expect(rejected.body.error.code).toBe('STORE_DATA_SOURCE_STALE');
    const empty = await t.app.inject({ method: 'GET', url: `/api/org/store-data/export?kind=sales&from=${d}&to=${d}`, headers: { cookie: s.owner.cookies, 'x-org-id': s.org } });
    expect(empty.body).not.toContain('지난달 상품');

    // POS 가 이번에 새로 저장한 파일 → 가져온다(저장 전 확인·기간 교체는 그대로)
    await writeFile(file, `날짜,상품명,수량\n${d},이번 상품,4\n`);
    const fresh = await go();
    expect((await s.owner.request('GET', `/api/org/pc/jobs/${fresh.id}`, { org: s.org })).body.sourceStale).toBe(false);
    const ok = await importFrom(fresh);
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ items: 1 });

    // 화면 조작 없이 이미 있는 파일을 읽는 절차·한 번짜리 읽기는 고친 때로 막지 않는다
    await utimes(file, old, old);
    const readOnly = await s.save('있는 파일 읽기', [{ kind: 'excel.read', input: { folder: 'POS', file: '판매.csv' } }]);
    const r = await s.run(readOnly.body.id);
    await s.drain();
    const j = (await s.getRun(r.id)).steps[0].job;
    expect((await importFrom(j)).status).toBe(200);
  });
});
