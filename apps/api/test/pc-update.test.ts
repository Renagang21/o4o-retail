import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { olderVersion, setupUrlOf } from '../src/modules/pc.js';
import { createMemoryStore } from '../src/storage.js';
import { activeOrg, createTestApp, makeAdmin, signUp } from './helpers.js';

/** PC 연결 프로그램 새 버전 알림: 옛 버전이 heartbeat 하면 내려받기 주소·sha256 을 함께 알려 준다 */

const SHA = 'a'.repeat(64);
const SIG = `${'A'.repeat(86)}==`;
let t: Awaited<ReturnType<typeof createTestApp>>;
const files = createMemoryStore();

beforeAll(async () => {
  t = await createTestApp({
    files,
    env: { PC_AGENT_LATEST_VERSION: '0.3.0', PC_AGENT_DOWNLOAD_URL: 'https://example.com/o4o-pc-agent-0.3.0.zip', PC_AGENT_DOWNLOAD_SHA256: SHA, PC_AGENT_DOWNLOAD_SIGNATURE: SIG },
  });
});
afterAll(async () => {
  await t.app.close();
});

describe('PC 연결 프로그램 업데이트 알림', () => {
  it('배포 파일은 앱 주소로 내려준다(정해진 이름만)', async () => {
    await files.put('public', 'agent/o4o-pc-agent-0.3.0.zip', Buffer.from('PK-zip'), { contentType: 'application/zip', metadata: {} });
    await files.put('public', 'agent/latest.json', Buffer.from('{}'), { contentType: 'application/json', metadata: {} });
    const ok = await t.app.inject({ method: 'GET', url: '/api/public/pc-agent/o4o-pc-agent-0.3.0.zip' });
    expect(ok.statusCode).toBe(200);
    expect(ok.headers['content-type']).toBe('application/zip');
    expect(ok.body).toBe('PK-zip');
    expect(ok.headers['content-length']).toBeUndefined(); // Cloud Run 32MiB 제한을 피해 나눠 보냄
    expect((await t.app.inject({ method: 'GET', url: '/api/public/pc-agent/o4o-pc-agent-9.9.9.zip' })).statusCode).toBe(404);
    expect((await t.app.inject({ method: 'GET', url: '/api/public/pc-agent/latest.json' })).statusCode).toBe(404);
    expect((await t.app.inject({ method: 'GET', url: '/api/public/pc-agent/..%2Forgs%2Fx' })).statusCode).toBe(404);

    // 한 번 실행하는 설치 파일(.cmd)도 같은 길로 받는다
    await files.put('public', 'agent/o4o-pc-agent-0.6.0-setup.cmd', Buffer.from('@echo off'), { contentType: 'application/octet-stream', metadata: {} });
    const setup = await t.app.inject({ method: 'GET', url: '/api/public/pc-agent/o4o-pc-agent-0.6.0-setup.cmd' });
    expect(setup.statusCode).toBe(200);
    expect(setup.headers['content-type']).toBe('application/octet-stream');
    expect(setup.headers['content-disposition']).toContain('o4o-pc-agent-0.6.0-setup.cmd');
    expect((await t.app.inject({ method: 'GET', url: '/api/public/pc-agent/o4o-pc-agent-0.6.0-setup.bat' })).statusCode).toBe(404);
  });

  it('설치 파일 주소는 설치 파일을 싣기 시작한 판(0.6.0)부터 배포판 옆 주소로 알린다', () => {
    const r = { sha256: SHA, signature: SIG };
    expect(setupUrlOf({ ...r, latestVersion: '0.6.0', downloadUrl: 'https://x.example/api/public/pc-agent/o4o-pc-agent-0.6.0.zip' })).toBe('https://x.example/api/public/pc-agent/o4o-pc-agent-0.6.0-setup.cmd');
    expect(setupUrlOf({ ...r, latestVersion: '0.5.2', downloadUrl: 'https://x.example/o4o-pc-agent-0.5.2.zip' })).toBeNull();
    expect(setupUrlOf({ ...r, latestVersion: null, downloadUrl: null })).toBeNull();
  });

  it('버전 비교', () => {
    expect(olderVersion('0.2.0', '0.3.0')).toBe(true);
    expect(olderVersion('0.3.0', '0.3.0')).toBe(false);
    expect(olderVersion('0.10.0', '0.3.0')).toBe(false);
    expect(olderVersion(undefined, '0.3.0')).toBe(true);
  });

  it('옛 버전에는 새 버전 정보를, 최신 버전에는 null 을 돌려준다', async () => {
    const admin = await signUp(t, 'upadmin');
    await makeAdmin(t, admin);
    const owner = await signUp(t, 'upowner');
    const org = await activeOrg(admin, owner, 'store', '업데이트 시험 매장');
    const view = await owner.request('GET', '/api/org/pc', { org });
    expect(view.body.latestAgentVersion).toBe('0.3.0');
    expect(view.body.agentDownloadUrl).toContain('https://');
    expect(view.body.agentSetupUrl).toBeNull(); // 0.3.0 은 설치 파일이 없는 판

    const code = await owner.request('POST', '/api/org/pc/pairing-codes', { org });
    const pair = await t.app.inject({ method: 'POST', url: '/api/pc-agent/pair', payload: { code: code.body.code, name: '카운터', platform: 'windows', agentVersion: '0.2.0' } });
    expect(pair.statusCode, pair.body).toBe(200);
    const auth = { authorization: `Bearer ${JSON.parse(pair.body).credential}` };

    const old = await t.app.inject({ method: 'POST', url: '/api/pc-agent/heartbeat', headers: auth, payload: { agentVersion: '0.2.0' } });
    expect(old.statusCode, old.body).toBe(200);
    expect(JSON.parse(old.body).update).toEqual({ latestVersion: '0.3.0', downloadUrl: 'https://example.com/o4o-pc-agent-0.3.0.zip', sha256: SHA, signature: SIG });

    expect(JSON.parse(old.body).hold).toBe(false);

    // 사람 확인을 기다리는 업무가 있으면 업데이트를 미루라고 알린다(업무 중 끊김 방지). 취소하면 풀린다
    const job = await owner.request('POST', '/api/org/pc/jobs', { org, body: { requestId: randomUUID(), deviceId: JSON.parse(pair.body).deviceId, kind: 'web.open', input: { url: 'https://example.com' } } });
    expect(job.status, JSON.stringify(job.body)).toBe(200);
    expect(job.body.status).toBe('waiting_for_user');
    const busy = await t.app.inject({ method: 'POST', url: '/api/pc-agent/heartbeat', headers: auth, payload: { agentVersion: '0.2.0' } });
    expect(JSON.parse(busy.body)).toMatchObject({ job: null, hold: true });
    await owner.request('POST', `/api/org/pc/jobs/${job.body.id}/cancel`, { org });
    const free = await t.app.inject({ method: 'POST', url: '/api/pc-agent/heartbeat', headers: auth, payload: { agentVersion: '0.2.0' } });
    expect(JSON.parse(free.body).hold).toBe(false);

    const cur = await t.app.inject({ method: 'POST', url: '/api/pc-agent/heartbeat', headers: auth, payload: { agentVersion: '0.3.0' } });
    expect(JSON.parse(cur.body).update).toBeNull();
    expect(JSON.parse(cur.body).hold).toBe(false);
  });
});
