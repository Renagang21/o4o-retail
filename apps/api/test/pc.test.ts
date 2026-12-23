import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, writeFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pcDevices, pcJobs, pcPairingCodes, pcProcedureRuns, pcProcedures } from '../src/db/schema/index.js';
import { recoverAllPcLeases } from '../src/modules/pc.js';
import { runRetention } from '../src/retention.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 매장 PC 연결 수용시험 (약국 O4O local-agent 정책 계승).
 * 일회용 코드 연결 · PC 자격증명 · 지정 PC · 정해진 업무만 · 위험 업무는 사람 확인 · 멱등성 ·
 * 임대 만료 시 needs_review · 해제/권한 변경 즉시 반영 · 실제 연결 프로그램으로 폴더 파일·CSV 읽기.
 */

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;
let server: string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let agent: any;

beforeAll(async () => {
  t = await createTestApp();
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
  server = await t.app.listen({ port: 0, host: '127.0.0.1' });
  process.env.O4O_AGENT_HOME = await mkdtemp(join(tmpdir(), 'o4o-agent-'));
  const agentPath = new URL('../../pc-agent/agent.mjs', import.meta.url).href; // 타입 선언 없는 실제 연결 프로그램
  agent = await import(/* @vite-ignore */ agentPath);
});
afterAll(async () => {
  await t.app.close();
});

async function store(label: string) {
  const owner = await signUp(t, label);
  const id = await activeOrg(admin, owner, 'store', `${label} 매장`);
  return { owner, id };
}
const job = (c: Client, org: string, body: Record<string, unknown>) => c.request('POST', '/api/org/pc/jobs', { org, body: { requestId: randomUUID(), ...body } });

describe('매장 PC 연결과 업무', () => {
  it('코드로 연결 → 지정 PC → 읽기 업무는 바로, 위험 업무는 사람 확인 후 실행된다 (실제 연결 프로그램)', async () => {
    const s = await store('pc');
    const none = await job(s.owner, s.id, { kind: 'system.info' });
    expect(none.status).toBe(409);
    expect(none.body.error.code).toBe('PC_NOT_DESIGNATED');

    const code = await s.owner.request('POST', '/api/org/pc/pairing-codes', { org: s.id });
    expect(code.body.code).toMatch(/^[A-Z0-9]{8}$/);
    // 틀린 코드
    await expect(agent.pair({ server, code: 'ZZZZZZZZ', name: '카운터' })).rejects.toThrow(/연결 코드/);
    const paired = await agent.pair({ server, code: code.body.code, name: '카운터 PC' });
    // 같은 코드는 한 번만
    await expect(agent.pair({ server, code: code.body.code, name: '다른 PC' })).rejects.toThrow();

    // 폴더 등록 (PC 쪽 별칭)
    const dir = await mkdtemp(join(tmpdir(), 'o4o-folder-'));
    await writeFile(join(dir, '거래처.csv'), '﻿바코드,상품명,수량\n8801234567893,수분크림,2\n8809876543210,"핸드크림, 대",1\n');
    await writeFile(join(dir, 'memo.txt'), 'x');
    const outside = await mkdtemp(join(tmpdir(), 'o4o-out-'));
    await writeFile(join(outside, 'secret.csv'), 'a,b\n1,2\n');
    await symlink(join(outside, 'secret.csv'), join(dir, 'link.csv'));
    const config = { ...(await agent.loadConfig()), server, folders: { 거래처: dir } };
    // 연결 프로그램은 서버마다 자격증명을 따로 둔다(O4O Retail·retailtok 을 한 PC 에서 함께 써도 서로 지우지 않음)
    const credential = (await agent.loadConnections()).find((c: { server: string }) => c.server === new URL(server).origin)!.credential as string;

    // 첫 heartbeat 로 별칭·온라인 상태가 보인다
    expect((await agent.pollOnce(config, credential)).job).toBeNull();
    const ov = await s.owner.request('GET', '/api/org/pc', { org: s.id });
    expect(ov.body.designated).toMatchObject({ id: paired.deviceId, online: true, folders: ['거래처'], updateError: null });

    // 업데이트 실패(되돌림)는 PC 화면에 보이고, 성공한 다음 heartbeat 에서 지워진다
    agent.updateState.failed = { version: '9.0.0', message: '설치하지 못했습니다. 이전 판으로 되돌렸습니다.', rolledBack: true, at: new Date().toISOString() };
    await agent.pollOnce(config, credential);
    expect((await s.owner.request('GET', '/api/org/pc', { org: s.id })).body.designated.updateError).toMatchObject({ version: '9.0.0', rolledBack: true });
    agent.updateState.failed = null;
    await agent.pollOnce(config, credential);
    expect((await s.owner.request('GET', '/api/org/pc', { org: s.id })).body.designated.updateError).toBeNull();

    // 읽기 업무: 바로 대기열
    const requestId = randomUUID();
    const list = await s.owner.request('POST', '/api/org/pc/jobs', { org: s.id, body: { requestId, kind: 'files.list', input: { folder: '거래처', extension: 'csv' } } });
    expect(list.body.status).toBe('queued');
    // 같은 requestId 재전송은 같은 업무, 다른 내용이면 409
    expect((await s.owner.request('POST', '/api/org/pc/jobs', { org: s.id, body: { requestId, kind: 'files.list', input: { folder: '거래처', extension: 'csv' } } })).body.id).toBe(list.body.id);
    expect((await s.owner.request('POST', '/api/org/pc/jobs', { org: s.id, body: { requestId, kind: 'system.info' } })).status).toBe(409);
    // PC 에 없는 별칭·경로 문자·임의 명령은 막는다
    expect((await job(s.owner, s.id, { kind: 'files.list', input: { folder: '없는폴더' } })).body.error.code).toBe('PC_FOLDER_UNKNOWN');
    expect((await job(s.owner, s.id, { kind: 'excel.read', input: { folder: '거래처', file: '../secret.csv' } })).status).toBe(400);
    expect((await job(s.owner, s.id, { kind: 'shell.exec', input: { cmd: 'del' } })).status).toBe(400);
    expect((await job(s.owner, s.id, { kind: 'web.open', input: { url: 'http://example.com' } })).status).toBe(400);

    let r = await agent.pollOnce(config, credential);
    expect(r.job.status).toBe('completed');
    const listed = await s.owner.request('GET', `/api/org/pc/jobs/${list.body.id}`, { org: s.id });
    expect(listed.body.status).toBe('completed');
    expect(listed.body.result.files.map((f: { name: string }) => f.name).sort()).toEqual(['거래처.csv']); // 링크는 목록에 넣지 않는다

    // 엑셀(CSV) 읽기
    const read = await job(s.owner, s.id, { kind: 'excel.read', input: { folder: '거래처', file: '거래처.csv' } });
    r = await agent.pollOnce(config, credential);
    const got = await s.owner.request('GET', `/api/org/pc/jobs/${read.body.id}`, { org: s.id });
    expect(got.body.result).toMatchObject({ header: ['바코드', '상품명', '수량'], totalRows: 2 });
    expect(got.body.result.rows[1]).toEqual(['8809876543210', '핸드크림, 대', '1']);
    // 등록 폴더 밖을 가리키는 링크는 읽지 않는다
    const link = await job(s.owner, s.id, { kind: 'excel.read', input: { folder: '거래처', file: 'link.csv' } });
    await agent.pollOnce(config, credential);
    const linked = await s.owner.request('GET', `/api/org/pc/jobs/${link.body.id}`, { org: s.id });
    expect(linked.body).toMatchObject({ status: 'failed', error: { code: 'PC_FILE_OUTSIDE' } });

    // 위험 업무: 확인 전에는 PC 에 내려가지 않는다
    const web = await job(s.owner, s.id, { kind: 'web.open', input: { url: 'https://example.com/' } });
    expect(web.body.status).toBe('waiting_for_user');
    expect((await agent.pollOnce(config, credential)).job).toBeNull();
    // 취소
    expect((await s.owner.request('POST', `/api/org/pc/jobs/${web.body.id}/cancel`, { org: s.id })).body.status).toBe('cancelled');
    expect((await s.owner.request('POST', `/api/org/pc/jobs/${web.body.id}/confirm`, { org: s.id })).status).toBe(409);

    // 실행 중 연결이 끊긴 위험 업무는 needs_review, 다시 내려가지 않는다
    // AI 는 프로그램을 실행하지 않는다: 프로그램 실행 업무는 없다
    const run = await job(s.owner, s.id, { kind: 'program.run', input: { program: '포스' } });
    expect(run.status).toBe(400);
    const web2 = await job(s.owner, s.id, { kind: 'web.open', input: { url: 'https://example.com/a' } });
    expect((await s.owner.request('POST', `/api/org/pc/jobs/${web2.body.id}/confirm`, { org: s.id })).body.status).toBe('queued');
    const hb = await fetch(`${server}/api/pc-agent/heartbeat`, { method: 'POST', headers: { authorization: `Bearer ${credential}`, 'content-type': 'application/json' }, body: JSON.stringify({ folders: ['거래처'] }) });
    expect((await hb.json()).job.id).toBe(web2.body.id);
    await t.db.update(pcJobs).set({ leaseUntil: new Date(Date.now() - 1000) }).where(eq(pcJobs.id, web2.body.id));
    expect((await agent.pollOnce(config, credential)).job).toBeNull();
    const review = await s.owner.request('GET', `/api/org/pc/jobs/${web2.body.id}`, { org: s.id });
    expect(review.body.status).toBe('needs_review');
    expect(review.body.nextAction).toContain('자동으로 다시 실행하지 않습니다');
    // 홈 '처리할 일' 건수는 목록·확인 처리와 같이 내가 요청한 작업만 센다
    const reviewCount = async () => ((await s.owner.request('GET', '/api/org/home', { org: s.id })).body.signals as { key: string; count: number }[]).find((x) => x.key === 'pc.review')?.count ?? 0;
    expect(await reviewCount()).toBe(1);
    const someone = await signUp(t, 'pc-someone');
    await t.db.update(pcJobs).set({ requestedBy: someone.userId }).where(eq(pcJobs.id, web2.body.id));
    expect(await reviewCount()).toBe(0);
    await t.db.update(pcJobs).set({ requestedBy: s.owner.userId }).where(eq(pcJobs.id, web2.body.id));
    // 늦게 온 결과는 받지 않는다
    const late = await fetch(`${server}/api/pc-agent/jobs/${web2.body.id}/result`, { method: 'POST', headers: { authorization: `Bearer ${credential}`, 'content-type': 'application/json' }, body: JSON.stringify({ status: 'completed' }) });
    expect(late.status).toBe(409);
    expect((await s.owner.request('POST', `/api/org/pc/jobs/${web2.body.id}/acknowledge`, { org: s.id })).body.reviewedAt).toBeTruthy();

    // 절차 저장·재사용
    const proc = await s.owner.request('POST', '/api/org/pc/procedures', { org: s.id, body: { sourceJobId: read.body.id, name: '거래처 엑셀 읽기', kind: 'excel.read', input: { folder: '거래처', file: '거래처.csv' }, followUp: '상품 정리 화면에 붙여 넣기' } });
    expect(proc.status).toBe(200);
    const again = await job(s.owner, s.id, { kind: 'excel.read', input: { folder: '거래처', file: '거래처.csv' }, procedureId: proc.body.id });
    expect(again.body.procedureId).toBe(proc.body.id);
    const procs = await s.owner.request('GET', '/api/org/pc/procedures', { org: s.id });
    expect(procs.body[0]).toMatchObject({ name: '거래처 엑셀 읽기', useCount: 1 });
  });

  it('다른 사업체·다른 구성원 PC 에는 보낼 수 없고, 해제·권한 변경은 바로 반영된다', async () => {
    const s = await store('pc2');
    const other = await store('pc2-other');
    const code = await s.owner.request('POST', '/api/org/pc/pairing-codes', { org: s.id });
    const paired = await agent.pair({ server, code: code.body.code, name: '두 번째 PC' });
    // 연결 프로그램은 서버마다 자격증명을 따로 둔다(O4O Retail·retailtok 을 한 PC 에서 함께 써도 서로 지우지 않음)
    const credential = (await agent.loadConnections()).find((c: { server: string }) => c.server === new URL(server).origin)!.credential as string;
    const config = { server, folders: {} };

    expect((await job(other.owner, other.id, { kind: 'system.info', deviceId: paired.deviceId })).status).toBe(404);
    expect((await other.owner.request('POST', `/api/org/pc/devices/${paired.deviceId}/revoke`, { org: other.id })).status).toBe(404);

    // 사업체 정지 → PC 연결도 즉시 막힘
    await admin.request('POST', `/api/admin/organizations/${s.id}/suspend`);
    await expect(agent.pollOnce(config, credential)).rejects.toMatchObject({ status: 403 });
    await admin.request('POST', `/api/admin/organizations/${s.id}/reactivate`);
    expect((await agent.pollOnce(config, credential)).job).toBeNull();

    // 대기 업무가 있는 PC 를 해제하면 업무는 취소되고 자격증명은 즉시 거부된다
    const pending = await job(s.owner, s.id, { kind: 'system.info' });
    expect((await s.owner.request('POST', `/api/org/pc/devices/${paired.deviceId}/revoke`, { org: s.id })).body.status).toBe('revoked');
    expect((await s.owner.request('GET', `/api/org/pc/jobs/${pending.body.id}`, { org: s.id })).body.status).toBe('cancelled');
    await expect(agent.pollOnce(config, credential)).rejects.toMatchObject({ status: 401 });
    // 틀린 자격증명
    const bad = await fetch(`${server}/api/pc-agent/heartbeat`, { method: 'POST', headers: { authorization: `Bearer pcd_${paired.deviceId}.${'A'.repeat(43)}` } });
    expect(bad.status).toBe(401);
    // 해제된 PC 는 지정 PC 에서도 빠진다
    expect((await s.owner.request('GET', '/api/org/pc', { org: s.id })).body.designated).toBeNull();
  });

  it('점검 보완: 다시 연결한 PC 가 지정되고, 하루 지난 대기 업무는 취소되고, 너무 큰 결과는 원인과 함께 실패한다', async () => {
    const s = await store('pc-fix');
    const pairOnce = async (name: string) => {
      const code = await s.owner.request('POST', '/api/org/pc/pairing-codes', { org: s.id });
      return agent.pair({ server, code: code.body.code, name }) as Promise<{ deviceId: string }>;
    };
    await pairOnce('옛 PC');
    const fresh = await pairOnce('새로 설치한 PC');
    expect((await s.owner.request('GET', '/api/org/pc', { org: s.id })).body.designated.id).toBe(fresh.deviceId);

    // 사람 확인을 기다리는 업무·절차가 하루 넘게 남으면 취소한다(나중에 실수로 실행되지 않게)
    const waiting = await job(s.owner, s.id, { kind: 'web.open', input: { url: 'https://example.com/' } });
    expect(waiting.body.status).toBe('waiting_for_user');
    const proc = await s.owner.request('POST', '/api/org/pc/procedures', { org: s.id, body: { name: '웹 열기', steps: [{ kind: 'web.open', input: { url: 'https://example.com/' } }] } });
    const run = await s.owner.request('POST', `/api/org/pc/procedures/${proc.body.id}/run`, { org: s.id, body: { requestId: randomUUID() } });
    expect(run.body.status).toBe('waiting_for_user');
    const recent = await job(s.owner, s.id, { kind: 'web.open', input: { url: 'https://example.com/b' } });
    const old = new Date(Date.now() - 25 * 3600_000);
    await t.db.update(pcJobs).set({ createdAt: old }).where(eq(pcJobs.id, waiting.body.id));
    await t.db.update(pcProcedureRuns).set({ createdAt: old }).where(eq(pcProcedureRuns.id, run.body.id));
    await recoverAllPcLeases(t.db);
    expect((await s.owner.request('GET', `/api/org/pc/jobs/${waiting.body.id}`, { org: s.id })).body).toMatchObject({ status: 'cancelled', error: { code: 'PC_EXPIRED' } });
    expect((await s.owner.request('GET', `/api/org/pc/runs/${run.body.id}`, { org: s.id })).body).toMatchObject({ status: 'cancelled', error: { code: 'PC_EXPIRED' } });
    expect((await s.owner.request('GET', `/api/org/pc/jobs/${recent.body.id}`, { org: s.id })).body.status).toBe('waiting_for_user');

    // 결과가 너무 크면 거절하지 않고 원인을 적어 실패로 남긴다(PC 가 같은 업무를 다시 맡지 않게)
    const credential = (await agent.loadConnections()).find((c: { server: string }) => c.server === new URL(server).origin)!.credential as string;
    const headers = { authorization: `Bearer ${credential}`, 'content-type': 'application/json' };
    const big = await job(s.owner, s.id, { kind: 'system.info' });
    const beat = await (await fetch(`${server}/api/pc-agent/heartbeat`, { method: 'POST', headers, body: '{}' })).json();
    expect(beat.job.id).toBe(big.body.id);
    const res = await fetch(`${server}/api/pc-agent/jobs/${big.body.id}/result`, { method: 'POST', headers, body: JSON.stringify({ status: 'completed', result: { blob: 'x'.repeat(256 * 1024 + 10) } }) });
    expect(res.status).toBe(200);
    expect((await s.owner.request('GET', `/api/org/pc/jobs/${big.body.id}`, { org: s.id })).body).toMatchObject({ status: 'failed', error: { code: 'PC_RESULT_TOO_LARGE' } });
    expect((await fetch(`${server}/api/pc-agent/heartbeat`, { method: 'POST', headers, body: '{}' }).then((r) => r.json())).job).toBeNull();

    // 쓰고 난 일회용 연결 코드는 만료 하루 뒤 지운다
    await t.db.update(pcPairingCodes).set({ expiresAt: old }).where(eq(pcPairingCodes.orgId, s.id));
    await runRetention(t.db);
    expect(await t.db.select().from(pcPairingCodes).where(eq(pcPairingCodes.orgId, s.id))).toHaveLength(0);
  });

  it('여러 단계 절차: 위험 단계가 있으면 한 번 확인 후 차례로 실행되고, 실패한 단계에서 멈춘다', async () => {
    const s = await store('pc3');
    const code = await s.owner.request('POST', '/api/org/pc/pairing-codes', { org: s.id });
    await agent.pair({ server, code: code.body.code, name: '절차 PC' });
    // 연결 프로그램은 서버마다 자격증명을 따로 둔다(O4O Retail·retailtok 을 한 PC 에서 함께 써도 서로 지우지 않음)
    const credential = (await agent.loadConnections()).find((c: { server: string }) => c.server === new URL(server).origin)!.credential as string;
    const dir = await mkdtemp(join(tmpdir(), 'o4o-steps-'));
    await writeFile(join(dir, '입고.csv'), '상품명,수량\n수분크림,3\n');
    const config = { server, folders: { 입고: dir } };
    await agent.pollOnce(config, credential); // 폴더 별칭·업무 목록 알림
    const drain = async () => {
      for (let i = 0; i < 6; i++) if (!(await agent.pollOnce(config, credential)).job) break;
    };

    // 이 PC(Linux 연결 프로그램)는 창 조작을 하지 못한다고 알렸다 → 미리 막는다
    const win = await job(s.owner, s.id, { kind: 'window.check', input: { program: '포스' } });
    expect(win.body.error.code).toBe('PC_TASK_UNSUPPORTED');
    // 창 입력은 한 줄·정해진 키만
    expect((await job(s.owner, s.id, { kind: 'window.input', input: { program: '포스', action: 'type', text: 'a\nb' } })).status).toBe(400);
    expect((await job(s.owner, s.id, { kind: 'window.input', input: { program: '포스', action: 'key', key: 'F5' } })).status).toBe(400);
    // 창 조작은 등록 없이 실행 중인 프로그램 이름으로 찾는다. 예전 판(0.4.0 전) 연결 프로그램에는 업데이트를 안내한다
    const [dev] = await t.db.select().from(pcDevices).where(eq(pcDevices.orgId, s.id));
    await t.db.update(pcDevices).set({ agentVersion: '0.3.2', capabilities: { folders: ['입고'], tasks: ['window.check', 'window.focus'] } }).where(eq(pcDevices.id, dev!.id));
    expect((await job(s.owner, s.id, { kind: 'window.check', input: { program: '엑셀' } })).body.error.code).toBe('PC_AGENT_UPDATE_REQUIRED');
    await t.db.update(pcDevices).set({ agentVersion: '0.4.0' }).where(eq(pcDevices.id, dev!.id));
    const list = await job(s.owner, s.id, { kind: 'window.check', input: {} });
    expect(list.body).toMatchObject({ status: 'queued', input: {} });
    const pick = await job(s.owner, s.id, { kind: 'window.focus', input: { program: 'Microsoft Excel', window: '132456' } });
    expect(pick.body).toMatchObject({ status: 'waiting_for_user', input: { program: 'Microsoft Excel', window: '132456' } });
    expect((await job(s.owner, s.id, { kind: 'window.focus', input: { program: '엑셀', window: 'abc' } })).status).toBe(400);
    for (const id of [list.body.id, pick.body.id]) await s.owner.request('POST', `/api/org/pc/jobs/${id}/cancel`, { org: s.id });
    await agent.pollOnce(config, credential); // 실제 연결 프로그램 판·업무 목록으로 되돌린다

    // 읽기만 있는 절차: 확인 없이 바로 시작, 단계가 차례로 끝난다
    const saved = await s.owner.request('POST', '/api/org/pc/procedures', {
      org: s.id,
      body: {
        name: '입고 파일 확인',
        steps: [
          { kind: 'files.list', input: { folder: '입고', extension: 'csv' } },
          { kind: 'excel.read', input: { folder: '입고', file: '입고.csv' }, note: '입고 표' },
        ],
      },
    });
    expect(saved.status).toBe(200);
    expect((await s.owner.request('POST', '/api/org/pc/procedures', { org: s.id, body: { name: '입고 파일 확인', steps: [{ kind: 'system.info' }] } })).body.error.code).toBe('PC_PROCEDURE_NAME');
    const requestId = randomUUID();
    const run = await s.owner.request('POST', `/api/org/pc/procedures/${saved.body.id}/run`, { org: s.id, body: { requestId } });
    expect(run.body).toMatchObject({ status: 'running', stepCount: 2, currentStep: 0 });
    expect((await s.owner.request('POST', `/api/org/pc/procedures/${saved.body.id}/run`, { org: s.id, body: { requestId } })).body.id).toBe(run.body.id);
    await drain();
    const done = await s.owner.request('GET', `/api/org/pc/runs/${run.body.id}`, { org: s.id });
    expect(done.body.status).toBe('completed');
    expect(done.body.steps.map((x: { job: { status: string } }) => x.job.status)).toEqual(['completed', 'completed']);
    expect(done.body.steps[1].job.result).toMatchObject({ header: ['상품명', '수량'], totalRows: 1 });

    // 위험 단계가 있는 절차: 전체를 한 번 확인해야 시작, 실패한 단계에서 멈추고 다음 단계는 만들지 않는다
    const risky = await s.owner.request('POST', '/api/org/pc/procedures', {
      org: s.id,
      body: {
        name: '없는 파일 읽고 웹 열기',
        steps: [
          { kind: 'excel.read', input: { folder: '입고', file: '없음.csv' } },
          { kind: 'web.open', input: { url: 'https://example.com/' } },
        ],
      },
    });
    const r2 = await s.owner.request('POST', `/api/org/pc/procedures/${risky.body.id}/run`, { org: s.id, body: { requestId: randomUUID() } });
    expect(r2.body.status).toBe('waiting_for_user');
    expect((await agent.pollOnce(config, credential)).job).toBeNull();
    expect((await s.owner.request('POST', `/api/org/pc/runs/${r2.body.id}/confirm`, { org: s.id })).body.status).toBe('running');
    await drain();
    const failed = await s.owner.request('GET', `/api/org/pc/runs/${r2.body.id}`, { org: s.id });
    expect(failed.body).toMatchObject({ status: 'failed', error: { code: 'PC_FILE_NOT_FOUND' } });
    expect(failed.body.steps[1].job).toBeNull();

    // 확인 대기 중 취소
    const r3 = await s.owner.request('POST', `/api/org/pc/procedures/${risky.body.id}/run`, { org: s.id, body: { requestId: randomUUID() } });
    expect((await s.owner.request('POST', `/api/org/pc/runs/${r3.body.id}/cancel`, { org: s.id })).body.status).toBe('cancelled');
    expect((await s.owner.request('POST', `/api/org/pc/runs/${r3.body.id}/confirm`, { org: s.id })).status).toBe(409);

    // 실행 중 단계를 취소하면 절차도 멈춘다
    const r4 = await s.owner.request('POST', `/api/org/pc/procedures/${saved.body.id}/run`, { org: s.id, body: { requestId: randomUUID() } });
    const first = (await s.owner.request('GET', `/api/org/pc/runs/${r4.body.id}`, { org: s.id })).body.steps[0].job;
    await s.owner.request('POST', `/api/org/pc/jobs/${first.id}/cancel`, { org: s.id });
    expect((await s.owner.request('GET', `/api/org/pc/runs/${r4.body.id}`, { org: s.id })).body.status).toBe('cancelled');

    // 다른 사업체는 절차·실행을 볼 수도 실행할 수도 없다
    const other = await store('pc3-other');
    expect((await other.owner.request('GET', `/api/org/pc/runs/${run.body.id}`, { org: other.id })).status).toBe(404);
    const otherCode = await other.owner.request('POST', '/api/org/pc/pairing-codes', { org: other.id });
    await agent.pair({ server, code: otherCode.body.code, name: '다른 매장 PC' });
    expect((await other.owner.request('POST', `/api/org/pc/procedures/${saved.body.id}/run`, { org: other.id, body: { requestId: randomUUID() } })).status).toBe(404);
    expect((await s.owner.request('GET', '/api/org/pc/runs', { org: s.id })).body).toHaveLength(4);

    // 0042 마이그레이션: 예전 '프로그램 실행' 단계는 '실행 중인 프로그램 확인'(같은 이름)으로 바뀌고 절차는 그대로 쓴다
    const [oldProc] = await t.db
      .insert(pcProcedures)
      .values({ orgId: s.id, name: '예전 포스 절차', createdBy: s.owner.userId, steps: [{ kind: 'program.run', input: { program: '포스' }, note: '포스 켜기' }, { kind: 'system.info', input: {} }] as never })
      .returning();
    const sqlText = await readFile(new URL('../drizzle/0042_pc_running_programs.sql', import.meta.url), 'utf8');
    for (const stmt of sqlText.split('--> statement-breakpoint')) await t.db.execute(sql.raw(stmt));
    const [fixed] = await t.db.select().from(pcProcedures).where(eq(pcProcedures.id, oldProc!.id));
    expect(fixed!.steps).toEqual([{ kind: 'window.check', input: { program: '포스', waitSeconds: 0 }, note: '포스 켜기' }, { kind: 'system.info', input: {} }]);
  });

  it('한 사람이 하루에 요청할 수 있는 PC 업무 수(300)를 넘으면 거절한다', async () => {
    const s = await store('pclimit');
    const code = await s.owner.request('POST', '/api/org/pc/pairing-codes', { org: s.id });
    const paired = await agent.pair({ server, code: code.body.code, name: '한도 PC' });
    await t.db.insert(pcJobs).values(
      Array.from({ length: 300 }, () => ({
        orgId: s.id,
        deviceId: paired.deviceId as string,
        requestedBy: s.owner.userId,
        channel: 'web',
        requestId: randomUUID(),
        fingerprint: 'x',
        kind: 'system.info',
        input: {},
        risk: 'read',
        status: 'completed' as const,
      })),
    );
    const res = await job(s.owner, s.id, { kind: 'system.info' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PC_DAILY_LIMIT');
  });
});
