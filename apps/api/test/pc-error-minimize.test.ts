import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PC_ERROR_FALLBACK } from '../src/mcp/tools/pc-common.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';
import { mcpClient } from './mcp-client.js';

/**
 * PC 업무 오류 글의 외부 AI 전달 최소화(o4o-management #45 7942837525, 합성 표식만).
 * 연결 프로그램이 경로·전화·이메일이 든 오류를 보낸 경우(예전 판 포함), 외부 AI 응답(legacy get_pc_task·get_pc_run·request_pc_task 재전송,
 * unified get_pc_task)에는 경로 모양·개인정보 모양이 없고 오류 코드와 원인 설명은 남는다. 저장값·웹 화면은 원문 그대로다.
 * 동의 철회·다른 매장·확인 대기·재전송 동작은 바뀌지 않는다.
 */
const SYN_PATH = "C:\\Users\\SYNTX 사용자\\Documents\\거래처";
const SYN_PHONE = '010-0000-1234';
const SYN_MAIL = 'syntx@example.invalid';
const RAW = `ENOENT: no such file or directory, scandir '${SYN_PATH}' ${SYN_PHONE}`;
const EXCEL = `엑셀을 읽지 못했습니다: ${SYN_PATH}\\발주.xlsx ${SYN_MAIL}`;
const leaks = (v: unknown) => /SYNTX|C:\\\\|010-0000-1234|syntx@/.test(JSON.stringify(v));

for (const toolset of ['legacy', 'unified'] as const) {
  describe(`PC 오류 외부 응답 최소화 (${toolset})`, () => {
    let t: Awaited<ReturnType<typeof createTestApp>>;
    let m: ReturnType<typeof mcpClient>;
    let owner: Client, other: Client;
    let org: string, otherOrg: string, access: string, clientId: string;
    let agentAuth: Record<string, string>;
    const heartbeat = async () => (await t.app.inject({ method: 'POST', url: '/api/pc-agent/heartbeat', headers: agentAuth, payload: { agentVersion: '0.6.1', folders: ['거래처'] } })).json().job as { id: string } | null;
    const fail = (id: string, error: object) => t.app.inject({ method: 'POST', url: `/api/pc-agent/jobs/${id}/result`, headers: agentAuth, payload: { status: 'failed', error } });
    const call = async (name: string, args: object, token = access) => {
      const r = await m.rpc(token, 'tools/call', { name, arguments: args });
      expect(r.status).toBe(200);
      const res = r.body.result as { isError?: boolean; structuredContent?: any; content: { text: string }[] };
      return { ok: !res.isError, data: res.structuredContent ?? {}, text: res.content.map((c) => c.text).join('\n') };
    };
    const request = (requestId: string, kind: string, input: Record<string, unknown>) =>
      toolset === 'unified' ? call('request_pc_task', { orgId: org, requestId, kind, ...input }) : call('request_pc_task', { orgId: org, requestId, kind, input });
    const getTask = (id: string) => (toolset === 'unified' ? call('get_pc_task', { orgId: org, id }) : call('get_pc_task', { orgId: org, jobId: id }));
    const getRun = (id: string) => (toolset === 'unified' ? call('get_pc_task', { orgId: org, id }) : call('get_pc_run', { orgId: org, runId: id }));

    beforeAll(async () => {
      t = await createTestApp(toolset === 'unified' ? { env: { MCP_TOOLSET: 'unified' } } : {});
      m = mcpClient(t);
      const admin = await signUp(t, `pce-admin-${toolset}`);
      await makeAdmin(t, admin);
      owner = await signUp(t, `pce-owner-${toolset}`);
      other = await signUp(t, `pce-other-${toolset}`);
      org = await activeOrg(admin, owner, 'store', 'PCE 시험 매장');
      otherOrg = await activeOrg(admin, other, 'store', 'PCE 다른 매장');
      const c = await m.connect(owner, 'retail:read retail:write pc:use offline_access');
      access = c.accessToken;
      clientId = c.clientId;
      const code = await owner.request('POST', '/api/org/pc/pairing-codes', { org });
      const pair = await t.app.inject({ method: 'POST', url: '/api/pc-agent/pair', payload: { code: code.body.code, name: 'PCE PC', platform: 'windows', agentVersion: '0.6.1' } });
      agentAuth = { authorization: `Bearer ${pair.json().credential}` };
      await heartbeat();
    });
    afterAll(async () => {
      await t.app.close();
    });

    it('단건: 경로·전화·이메일은 외부 응답에서 빠지고 코드·원인은 남는다. 저장값·웹 화면은 원문', async () => {
      // 예전 연결 프로그램처럼 원문을 PC_TASK_FAILED 로 보낸 경우 → 고정 안내
      const rid = randomUUID();
      const a = await request(rid, 'files.list', { folder: '거래처' });
      expect(a.ok).toBe(true);
      const ja = (await heartbeat())!;
      expect((await fail(ja.id, { code: 'PC_TASK_FAILED', message: RAW })).statusCode).toBe(200);
      const ga = await getTask(ja.id);
      expect(ga.data.error).toEqual({ code: 'PC_TASK_FAILED', message: PC_ERROR_FALLBACK });
      expect(leaks(ga.data) || leaks(ga.text)).toBe(false);
      // 알려진 코드는 원인 설명을 남기고 경로·개인정보 모양만 바꾼다
      const b = await request(randomUUID(), 'excel.read', { folder: '거래처', file: '발주.xlsx' });
      const jb = (await heartbeat())!;
      await fail(jb.id, { code: 'PC_EXCEL_READ', message: EXCEL });
      const gb = await getTask(jb.id);
      expect(gb.data.error.code).toBe('PC_EXCEL_READ');
      expect(gb.data.error.message).toMatch(/^엑셀을 읽지 못했습니다: \[경로\]/);
      expect(gb.data.error.message).toContain('[가림]');
      expect(leaks(gb.data) || leaks(gb.text)).toBe(false);
      void b;
      // 같은 requestId 재전송: 같은 업무를 돌려주고(새로 만들지 않음) 오류도 같은 범위로
      const again = await request(rid, 'files.list', { folder: '거래처' });
      expect(again.data.id).toBe(ja.id);
      expect(leaks(again.data) || leaks(again.text)).toBe(false);
      // 저장값과 웹 화면(사람이 보는 곳)은 원문 그대로
      const web = await owner.request('GET', `/api/org/pc/jobs/${ja.id}`, { org });
      expect(web.body.error).toEqual({ code: 'PC_TASK_FAILED', message: RAW });
    });

    it('절차: 실패한 단계 오류와 실행 오류도 외부 응답에서 줄인다', async () => {
      const p = await owner.request('POST', '/api/org/pc/procedures', { org, body: { name: 'PCE 절차', steps: [{ kind: 'files.list', input: { folder: '거래처' } }] } });
      expect(p.status).toBe(200);
      const run = (await owner.request('POST', `/api/org/pc/procedures/${p.body.id}/run`, { org, body: { requestId: randomUUID() } })).body;
      const j = (await heartbeat())!;
      await fail(j.id, { code: 'PC_FOLDER_UNAVAILABLE', message: `'거래처' 폴더를 열 수 없습니다. ${SYN_PATH}` });
      const g = await getRun(run.id);
      expect(g.ok).toBe(true);
      expect(leaks(g.data) || leaks(g.text)).toBe(false);
      expect(JSON.stringify(g.data)).toContain('PC_FOLDER_UNAVAILABLE');
      expect(JSON.stringify(g.data)).toContain("'거래처' 폴더를 열 수 없습니다");
      const web = await owner.request('GET', `/api/org/pc/runs/${run.id}`, { org });
      expect(JSON.stringify(web.body)).toContain('SYNTX');
    });

    it('확인 대기·다른 매장·동의 철회는 그대로', async () => {
      const w = await request(randomUUID(), 'web.open', { url: 'https://example.com/' });
      expect(w.data.status).toBe('waiting_for_user');
      expect(await heartbeat()).toBeNull();
      const forOther = toolset === 'unified' ? await call('get_pc_connection', { orgId: otherOrg }) : await call('get_pc_connection', { orgId: otherOrg });
      expect(forOther.ok).toBe(false);
      await m.revokeConsent(owner, clientId);
      expect((await m.rpc(access, 'tools/call', { name: 'get_pc_connection', arguments: { orgId: org } })).status).toBe(401);
    });
  });
}
