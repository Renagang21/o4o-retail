import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createGeminiClient, toGeminiSchema, type GeminiClient, type GeminiContent } from '../src/ai/gemini.js';
import { createGoogleVoice } from '../src/ai/voice.js';
import { aiUsageLogs } from '../src/db/schema/index.js';
import { activeOrg, createTestApp, makeAdmin, signUp, type Client } from './helpers.js';

/**
 * 내장 업무 AI 수용시험 (약국 O4O Runtime 정책 계승).
 * 같은 업무 함수·권한 · 쓰기는 제안만 · 확인 후 실행(requestId 멱등) · 역할별 도구 · 대화 미저장·사용량 기록 ·
 * 한도 · 모두의 AI 는 켤 수 없음 · 키는 헤더로만.
 */

type Script = (req: { contents: GeminiContent[]; tools: { name: string }[] }) => GeminiContent['parts'];
let script: Script = () => [{ text: '안녕하세요' }];
const seen: { contents: GeminiContent[]; tools: { name: string }[]; system: string }[] = [];
const fake: GeminiClient = {
  async generate(req) {
    seen.push(JSON.parse(JSON.stringify(req)));
    return { content: { role: 'model', parts: script(req) }, usage: { inputTokens: 1000, outputTokens: 200 } };
  },
};

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Client;

beforeAll(async () => {
  t = await createTestApp({ gemini: fake, voice: null });
  admin = await signUp(t, 'admin');
  await makeAdmin(t, admin);
});
afterAll(async () => {
  await t.app.close();
});

const chat = (c: Client, org: string, text: string) => c.request('POST', '/api/org/ai/chat', { org, body: { messages: [{ role: 'user', text }] } });
const lastFnResponse = () => {
  const c = seen[seen.length - 1]!.contents;
  return c[c.length - 1]!.parts.map((p) => p.functionResponse);
};

describe('내장 업무 AI', () => {
  it('조회는 같은 업무 함수로 바로, 쓰기는 제안만 하고 확인 후 실행한다', async () => {
    const owner = await signUp(t, 'ai-owner');
    const org = await activeOrg(admin, owner, 'store', 'AI 매장');
    const p = await owner.request('POST', '/api/org/products', { org, body: { name: `AI 시험 상품 ${randomUUID().slice(0, 4)}` } });
    expect(p.status).toBe(201);

    // 1차: 모델이 요약을 조회 → 2차: 취급상품 등록을 제안 → 3차: 글로 답
    let round = 0;
    script = () => {
      round++;
      if (round === 1) return [{ functionCall: { name: 'get_work_summary', args: {} }, thoughtSignature: 'sig-1' }];
      if (round === 2) return [{ functionCall: { name: 'add_listing', args: { productId: p.body.id, priceWon: 12000 } } }];
      return [{ text: '요약을 확인했고, 확인 카드의 실행을 눌러 주세요.' }];
    };
    seen.length = 0;
    const r = await chat(owner, org, '오늘 매장 상황 알려 주고 이 상품 취급상품으로 올려 줘');
    expect(r.status).toBe(200);
    expect(r.body.toolsUsed).toEqual(['get_work_summary', 'add_listing']);
    expect(r.body.proposals).toHaveLength(1);
    expect(r.body.proposals[0]).toMatchObject({ tool: 'add_listing', args: { productId: p.body.id, priceWon: 12000 } });
    // 서명 포함 모델 응답을 그대로 돌려보냈다
    expect(seen[1]!.contents.some((c) => c.parts.some((x) => x.thoughtSignature === 'sig-1'))).toBe(true);
    // 조회 결과는 업무 함수 결과
    const summary = seen[1]!.contents[seen[1]!.contents.length - 1]!.parts[0]!.functionResponse!.response as { result: { listings: number; role: string } };
    expect(summary.result).toMatchObject({ listings: 0, role: 'owner' });
    // 쓰기는 아직 실행되지 않음
    expect((await owner.request('GET', '/api/org/listings', { org })).body).toHaveLength(0);
    expect(lastFnResponse()[0]!.response).toMatchObject({ status: 'waiting_for_user_confirmation' });
    // 매장 역할에 맞는 도구만 (공급자 전용 도구 없음, 콘텐츠 제작 도구 없음)
    const names = seen[0]!.tools.map((x) => x.name);
    expect(names).toContain('add_listing');
    expect(names).not.toContain('list_supplier_offers');
    expect(names.some((n) => /content/.test(n))).toBe(false);

    // 확인 없이 실행 불가
    const prop = r.body.proposals[0];
    expect((await owner.request('POST', '/api/org/ai/actions', { org, body: { requestId: prop.requestId, tool: prop.tool, args: prop.args } })).status).toBe(400);
    const run = await owner.request('POST', '/api/org/ai/actions', { org, body: { requestId: prop.requestId, tool: prop.tool, args: prop.args, confirmed: true } });
    expect(run.status).toBe(200);
    expect(run.body.replayed).toBe(false);
    const again = await owner.request('POST', '/api/org/ai/actions', { org, body: { requestId: prop.requestId, tool: prop.tool, args: prop.args, confirmed: true } });
    expect(again.body.replayed).toBe(true);
    expect((await owner.request('POST', '/api/org/ai/actions', { org, body: { requestId: prop.requestId, tool: prop.tool, args: { ...prop.args, priceWon: 1 }, confirmed: true } })).status).toBe(409);
    expect((await owner.request('GET', '/api/org/listings', { org })).body).toHaveLength(1);
    // 조회 도구는 실행 경로로 부를 수 없다
    expect((await owner.request('POST', '/api/org/ai/actions', { org, body: { requestId: randomUUID(), tool: 'list_listings', args: {}, confirmed: true } })).status).toBe(400);

    // 사용량만 남고 대화 내용은 저장하지 않는다
    const logs = await t.db.select().from(aiUsageLogs);
    const mine = logs.filter((l) => l.orgId === org);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ kind: 'chat', inputTokens: 3000, outputTokens: 600, toolCalls: 2 });
    expect(JSON.stringify(mine)).not.toContain('오늘 매장 상황');
  });

  it('직원은 권한 밖 도구를 받지 못하고, 모델이 불러도 막힌다. 오류에는 다음 조치를 붙인다', async () => {
    const owner = await signUp(t, 'ai-o2');
    const org = await activeOrg(admin, owner, 'store', 'AI 매장2');
    const staff = await signUp(t, 'ai-staff');
    const inv = await owner.request('POST', '/api/org/invitations', { org, body: { email: staff.email, role: 'staff' } });
    await staff.request('POST', '/api/invitations/accept', { body: { token: inv.body.token } });
    const members = await owner.request('GET', '/api/org/members', { org });
    const m = members.body.members.find((x: { email: string }) => x.email === staff.email);
    await owner.request('POST', `/api/org/members/${m.id}/approve`, { org });

    script = (req) => (req.contents.length === 1 ? [{ functionCall: { name: 'get_trade_stats', args: {} } }, { functionCall: { name: 'get_order', args: { orderId: randomUUID() } } }] : [{ text: '권한이 없습니다.' }]);
    seen.length = 0;
    const r = await chat(staff, org, '이번 달 매입 얼마야?');
    expect(r.status).toBe(200);
    expect(seen[0]!.tools.map((x) => x.name)).not.toContain('get_trade_stats');
    const [denied, missing] = lastFnResponse();
    expect(denied!.response).toMatchObject({ error: { code: 'FORBIDDEN' } });
    expect(missing!.response).toMatchObject({ error: { code: 'NOT_FOUND', nextAction: expect.any(String) } });
  });

  it('공급자는 공급 상품·모집 도구를 쓰고, PC 업무 제안은 확인 후 PC 대기열에 들어간다', async () => {
    const owner = await signUp(t, 'ai-sup');
    const org = await activeOrg(admin, owner, 'supplier', 'AI 공급');
    const code = await owner.request('POST', '/api/org/pc/pairing-codes', { org });
    await t.app.inject({ method: 'POST', url: '/api/pc-agent/pair', payload: { code: code.body.code, name: 'AI PC', platform: 'windows', agentVersion: '0.1.0' } });
    script = (req) =>
      req.contents.length === 1
        ? [{ functionCall: { name: 'list_supplier_offers', args: {} } }, { functionCall: { name: 'request_pc_task', args: { kind: 'system.info', input: {} } } }]
        : [{ text: '확인 카드를 눌러 주세요.' }];
    seen.length = 0;
    const r = await chat(owner, org, '공급 상품 보고 PC 상태도 확인해 줘');
    expect(lastFnResponse()[0]!.response).toMatchObject({ result: { total: 0 } });
    const prop = r.body.proposals[0];
    expect(prop.tool).toBe('request_pc_task');
    const run = await owner.request('POST', '/api/org/ai/actions', { org, body: { ...prop, confirmed: true } });
    expect(run.body.result).toMatchObject({ status: 'queued', channel: 'ai', kind: 'system.info' });
  });

  it('관리자: 모델·한도·단가 설정, 사용량·비용, 모두의 AI 는 켤 수 없음, 한도 초과 429', async () => {
    const owner = await signUp(t, 'ai-q');
    const org = await activeOrg(admin, owner, 'store', 'AI 한도');
    expect((await owner.request('GET', '/api/admin/ai/settings')).status).toBe(403);
    const cur = await admin.request('GET', '/api/admin/ai/settings');
    expect(cur.body).toMatchObject({ keyConfigured: true, settings: { provider: 'google', modu: { enabled: false } } });
    const modu = await admin.request('POST', '/api/admin/ai/settings', { body: { ...cur.body.settings, modu: { enabled: true, note: '' } } });
    expect(modu.status).toBe(400);
    expect(modu.body.error.code).toBe('AI_PROVIDER_NOT_AVAILABLE');
    const saved = await admin.request('POST', '/api/admin/ai/settings', {
      body: { ...cur.body.settings, monthlyRequestsPerOrg: 1, pricing: { [cur.body.settings.model]: { inputUsdPerMTok: 0.5, outputUsdPerMTok: 3 } }, usdKrw: 1400 },
    });
    expect(saved.status).toBe(200);
    script = () => [{ text: '네' }];
    expect((await chat(owner, org, '안녕')).status).toBe(200);
    const over = await chat(owner, org, '또');
    expect(over.status).toBe(429);
    expect(over.body.error.code).toBe('AI_QUOTA');
    const usage = await admin.request('GET', '/api/admin/ai/usage');
    const row = usage.body.rows.find((x: { orgId: string }) => x.orgId === org);
    // 1000×0.5 + 200×3 = 1100 µUSD → 1.54원 → 2원
    expect(row).toMatchObject({ requests: 1, inputTokens: 1000, outputTokens: 200, costMicroUsd: 1100, costWon: 2 });
    // 끄면 503
    await admin.request('POST', '/api/admin/ai/settings', { body: { ...saved.body, enabled: false, monthlyRequestsPerOrg: 1000 } });
    expect((await chat(owner, org, '안녕')).body.error.code).toBe('AI_NOT_CONFIGURED');
    await admin.request('POST', '/api/admin/ai/settings', { body: { ...saved.body, enabled: true, monthlyRequestsPerOrg: 1000 } });
    // 음성: Google 음성이 없으면 브라우저 음성
    expect((await owner.request('GET', '/api/org/ai', { org })).body).toMatchObject({ available: true, voiceMode: 'browser' });
    expect((await owner.request('POST', '/api/org/ai/voice/speak', { org, body: { text: '안녕' } })).status).toBe(503);
  });
});

describe('Google 호출 형식', () => {
  it('Gemini: 키는 헤더로만 보내고 함수 선언을 붙인다. 오류 본문은 그대로 내보내지 않는다', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const client = createGeminiClient('fake-key-for-tests-only', (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: 'ok' }] } }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2, thoughtsTokenCount: 1 } }), { status: 200 });
    }) as typeof fetch);
    const r = await client.generate({ model: 'gemini-test', system: 's', contents: [{ role: 'user', parts: [{ text: 'q' }] }], tools: [{ name: 'x', description: 'd', parameters: { type: 'object' } }] });
    expect(r.usage).toEqual({ inputTokens: 5, outputTokens: 3 });
    expect(calls[0]!.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent');
    expect(calls[0]!.url).not.toContain('fake-key');
    expect((calls[0]!.init.headers as Record<string, string>)['x-goog-api-key']).toBe('fake-key-for-tests-only');
    expect(JSON.parse(String(calls[0]!.init.body)).tools[0].functionDeclarations[0].name).toBe('x');

    const failing = createGeminiClient('fake-key-for-tests-only', (async () => new Response(JSON.stringify({ error: { status: 'PERMISSION_DENIED', message: 'secret detail' } }), { status: 403 })) as unknown as typeof fetch);
    await expect(failing.generate({ model: 'gemini-test', system: '', contents: [], tools: [] })).rejects.toMatchObject({ code: 'AI_PROVIDER_ERROR', message: expect.not.stringContaining('secret detail') });
  });

  it('함수 선언 스키마는 Gemini 가 받는 형태로 줄인다', () => {
    const s = toGeminiSchema(z.object({ id: z.uuid(), n: z.number().int().min(1).optional(), m: z.record(z.string(), z.unknown()), u: z.union([z.string(), z.number()]) }));
    expect(s).toEqual({
      type: 'object',
      properties: { id: { type: 'string' }, n: { type: 'integer', minimum: 1 }, m: { type: 'object' }, u: { type: 'string' } },
      required: ['id', 'm', 'u'],
    });
  });

  it('음성: STT v2·TTS v1 주소와 인증 헤더', async () => {
    const urls: string[] = [];
    const voice = createGoogleVoice('o4o-test-project', (async (url: string, init: RequestInit) => {
      urls.push(url);
      expect((init.headers as Record<string, string>).authorization).toBe('Bearer fake-token');
      return new Response(JSON.stringify(url.startsWith('https://speech.') ? { results: [{ alternatives: [{ transcript: '수분크림 재고' }] }], metadata: { totalBilledDuration: '3s' } } : { audioContent: 'AAAA' }), { status: 200 });
    }) as typeof fetch, async () => 'fake-token');
    expect(await voice.transcribe(Buffer.from('x'), 'audio/wav')).toEqual({ text: '수분크림 재고', seconds: 3 });
    expect(await voice.synthesize('안녕하세요')).toEqual({ audioBase64: 'AAAA', mimeType: 'audio/mpeg' });
    expect(urls).toEqual([
      'https://speech.googleapis.com/v2/projects/o4o-test-project/locations/global/recognizers/_:recognize',
      'https://texttospeech.googleapis.com/v1/text:synthesize',
    ]);
  });
});

describe('내장 업무 AI 사업체 격리', () => {
  it('다른 사업체로는 대화·실행할 수 없고, 모델이 부른 조회도 지금 사업체 자료만 돌려준다', async () => {
    const owner = await signUp(t, 'ai-iso');
    const org = await activeOrg(admin, owner, 'store', 'AI 격리 매장');
    const other = await signUp(t, 'ai-iso-other');
    const otherOrg = await activeOrg(admin, other, 'store', 'AI 남의 매장');
    const p = await other.request('POST', '/api/org/products', { org: otherOrg, body: { name: `남의 상품 ${randomUUID().slice(0, 4)}` } });
    const add = await other.request('POST', '/api/org/ai/actions', { org: otherOrg, body: { requestId: randomUUID(), tool: 'add_listing', args: { productId: p.body.id, priceWon: 5000 }, confirmed: true } });
    expect(add.status).toBe(200);

    script = () => [{ text: '안녕하세요' }];
    expect((await chat(owner, otherOrg, '남의 매장 보여 줘')).status).toBe(403);
    const foreignRun = await owner.request('POST', '/api/org/ai/actions', { org: otherOrg, body: { requestId: randomUUID(), tool: 'add_listing', args: { productId: p.body.id, priceWon: 1 }, confirmed: true } });
    expect(foreignRun.status).toBe(403);

    let round = 0;
    script = () => (++round === 1 ? [{ functionCall: { name: 'list_listings', args: {} } }] : [{ text: '취급상품이 없습니다.' }]);
    seen.length = 0;
    const r = await chat(owner, org, '취급상품 보여 줘');
    expect(r.status).toBe(200);
    expect(JSON.stringify(lastFnResponse())).not.toContain(p.body.id);
    expect((await other.request('GET', '/api/org/listings', { org: otherOrg })).body).toHaveLength(1);
  });
});
