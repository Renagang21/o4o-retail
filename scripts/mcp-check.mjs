#!/usr/bin/env node
// 원격 MCP 주소를 카카오 PlayMCP 기준(서버 개발가이드 2026.10.06·심사 정책)으로 점검하고 응답 시간을 잰다.
//   node scripts/mcp-check.mjs https://retailtok.co.kr/mcp [--runs 100] [--query 시범] [--call '이름={"인수":"값"}' …] [--json]
// - 회원 도구까지 재려면 PlayMCP·시험 연결로 받은 접근 토큰을 환경변수 MCP_CHECK_TOKEN 에 넣는다.
//   --call 로 조회·작성 도구를 더 잰다(토큰 필요). 작성 도구는 심사·시험용 사업체에만 쓴다. 같은 requestId 는 다시 만들지 않으므로
//   인수의 "requestId":"*" 는 호출마다 새 값으로 바꾼다.
//   토큰은 출력·기록에 남기지 않는다. 저장소·문서에 적지 않는다.
// - 점검: MCP 판, 도구 수(20 이하), 도구 이름(영문·숫자·_·-, kakao 금지), 설명(1,024자 이하·서비스 영·국문 이름),
//   표시 5종, 토큰 없는 회원 도구 401(WWW-Authenticate), 공개 도구 결과(글·24,000자 이하), 응답 시간(평균 100ms·p99 3초).
// - 응답 시간은 이 컴퓨터에서 잰 값이라 네트워크 왕복이 들어간다. 서버가 응답에 싣는 Server-Timing(app)으로
//   서버 처리와 네트워크(전체 − 서버)를 나눈다. up(인스턴스가 뜬 뒤 지난 시간)이 짧으면 처음 시작한 인스턴스다.
// - 도구마다 첫 호출(연결 맺기 포함)을 따로 적고, 평균·p95·p99 는 이어진 호출로 낸다.
// 바깥 의존성 없이 Node 22 fetch 만 쓴다.

const PROTOCOLS = ['2025-03-26', '2025-06-18', '2025-11-25'];
const MAX_TOOLS = 20;
const MAX_TEXT = 24_000;
const AVG_MS = 100;
const P99_MS = 3_000;
const SERVICE_NAMES = [['O4O Retail', '오포오'], ['retailtok', '리테일톡']];
const HINTS = ['title', 'readOnlyHint', 'destructiveHint', 'openWorldHint', 'idempotentHint'];

/** JSON 또는 SSE(data: …) 응답에서 JSON-RPC 본문을 꺼낸다 */
async function bodyOf(res) {
  const text = await res.text();
  if (!text) return null;
  if (text.trimStart().startsWith('{')) return JSON.parse(text);
  const data = text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).pop();
  return data ? JSON.parse(data) : null;
}

async function post(url, method, params, token, id = 1) {
  const started = performance.now();
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await bodyOf(res);
  const ms = performance.now() - started;
  const timing = res.headers.get('server-timing') ?? '';
  const server = Number(/app;dur=([\d.]+)/.exec(timing)?.[1]);
  const up = Number(/up;dur=(\d+)/.exec(timing)?.[1]);
  return { status: res.status, headers: res.headers, body, ms, server: Number.isFinite(server) ? server : null, up: Number.isFinite(up) ? up : null };
}

const stats = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const at = (p) => s[Math.min(s.length - 1, Math.ceil(s.length * p) - 1)];
  const r = (n) => Math.round(n * 10) / 10;
  return { avg: r(s.reduce((a, b) => a + b, 0) / s.length), p95: r(at(0.95)), p99: r(at(0.99)), max: r(s[s.length - 1]) };
};

/**
 * 점검 결과: { checks: [{ name, ok, detail }], latency: { name: {avg,p99,max} } }.
 * token 이 없으면 회원 도구 호출 시간은 재지 않는다.
 */
export async function checkMcp(url, { runs = 30, query = '시범', token, publicTool = 'find_stores', memberTool = 'workspace', calls = [] } = {}) {
  const checks = [];
  const add = (name, ok, detail = '') => checks.push({ name, ok: Boolean(ok), detail });

  const init = await post(url, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'o4o-mcp-check', version: '1' } });
  const version = init.body?.result?.protocolVersion;
  add('initialize 200·MCP 판', init.status === 200 && PROTOCOLS.includes(version), `HTTP ${init.status}, ${version ?? '없음'}`);

  const list = await post(url, 'tools/list', {});
  const tools = list.body?.result?.tools ?? [];
  add(`도구 수 ${MAX_TOOLS}개 이하`, list.status === 200 && tools.length > 0 && tools.length <= MAX_TOOLS, `${tools.length}개`);
  const badName = tools.filter((t) => !/^[A-Za-z0-9_-]{1,128}$/.test(t.name) || /kakao/i.test(t.name)).map((t) => t.name);
  add('도구 이름(영문·숫자·_·-, kakao 없음)', badName.length === 0, badName.join(', '));
  // 서비스 영·국문 이름: O4O Retail(오포오 리테일) 또는 retailtok(리테일톡). 한 설명 안에 같은 서비스의 두 이름이 함께 있어야 한다.
  const named = (d) => SERVICE_NAMES.some(([en, ko]) => d.includes(en) && d.includes(ko));
  const badDesc = tools.filter((t) => !t.description || t.description.length > 1024 || !named(t.description)).map((t) => t.name);
  add('설명 1,024자 이하·서비스 영·국문 이름', badDesc.length === 0, badDesc.join(', '));
  const badHints = tools.filter((t) => HINTS.some((h) => t.annotations?.[h] === undefined)).map((t) => t.name);
  add('표시 5종(title·readOnly·destructive·openWorld·idempotent)', badHints.length === 0, badHints.join(', '));
  const noSchema = tools.filter((t) => t.inputSchema?.type !== 'object').map((t) => t.name);
  add('입력 형식(inputSchema object)', noSchema.length === 0, noSchema.join(', '));

  if (tools.some((t) => t.name === memberTool)) {
    const anon = await post(url, 'tools/call', { name: memberTool, arguments: {} });
    add(`토큰 없는 회원 도구(${memberTool}) 401·WWW-Authenticate`, anon.status === 401 && /Bearer/i.test(anon.headers.get('www-authenticate') ?? ''), `HTTP ${anon.status}`);
  }

  const pub = tools.find((t) => t.name === publicTool);
  const firstString = pub && Object.entries(pub.inputSchema?.properties ?? {}).find(([, v]) => v?.type === 'string')?.[0];
  const pubArgs = firstString ? { [firstString]: query } : {};
  if (pub) {
    const r = await post(url, 'tools/call', { name: publicTool, arguments: pubArgs });
    const content = r.body?.result?.content ?? [];
    const text = content.find((c) => c.type === 'text')?.text ?? '';
    add(`공개 도구(${publicTool}) 글 결과·${MAX_TEXT.toLocaleString()}자 이하`, r.status === 200 && !r.body?.result?.isError && text.length > 0 && text.length <= MAX_TEXT, `HTTP ${r.status}, ${text.length}자`);
    add(`공개 도구(${publicTool}) 글이 JSON 그대로가 아님(마크다운)`, text.length > 0 && !text.trimStart().startsWith('{'), text.slice(0, 40).replace(/\n/g, ' '));
  }

  if (token) {
    const r = await post(url, 'tools/call', { name: memberTool, arguments: {} }, token);
    add(`토큰으로 회원 도구(${memberTool}) 호출`, r.status === 200 && !r.body?.result?.isError, `HTTP ${r.status}`);
  }

  // 응답 시간: 전체(total)·서버 처리(server)·네트워크(network = total − server). 첫 호출은 따로(first)
  const latency = {};
  const time = async (name, method, params, tk) => {
    const fresh = () => JSON.parse(JSON.stringify(params), (k, v) => (k === 'requestId' && v === '*' ? crypto.randomUUID() : v));
    const first = await post(url, method, fresh(), tk, 2);
    const xs = [];
    for (let i = 0; i < runs; i++) xs.push(await post(url, method, fresh(), tk, i + 3));
    const failed = [first, ...xs].filter((x) => x.status !== 200 || x.body?.error || x.body?.result?.isError).length;
    const withServer = xs.filter((x) => x.server !== null);
    latency[name] = {
      runs,
      failed,
      first: { total: Math.round(first.ms), server: first.server, up: first.up },
      total: stats(xs.map((x) => x.ms)),
      ...(withServer.length ? { server: stats(withServer.map((x) => x.server)), network: stats(withServer.map((x) => x.ms - x.server)) } : {}),
    };
  };
  await time('tools/list', 'tools/list', {});
  if (pub) await time(publicTool, 'tools/call', { name: publicTool, arguments: pubArgs });
  if (token) await time(memberTool, 'tools/call', { name: memberTool, arguments: {} }, token);
  for (const c of token ? calls : []) await time(c.name, 'tools/call', { name: c.name, arguments: c.args }, token);
  for (const [name, s] of Object.entries(latency)) {
    const parts = [`전체 평균 ${s.total.avg}ms·p95 ${s.total.p95}ms·p99 ${s.total.p99}ms`];
    if (s.server) parts.push(`서버 평균 ${s.server.avg}ms·p99 ${s.server.p99}ms`, `네트워크 평균 ${s.network.avg}ms`);
    parts.push(`첫 호출 ${s.first.total}ms${s.first.up !== null ? `(인스턴스 ${Math.round(s.first.up / 1000)}초 째)` : ''}`, `${runs}회`);
    if (s.failed) parts.push(`실패 ${s.failed}회`);
    add(`응답 시간 ${name}: 평균 ${AVG_MS}ms·p99 ${P99_MS}ms 이내`, !s.failed && s.total.avg <= AVG_MS && s.total.p99 <= P99_MS, parts.join(', '));
  }
  // 서버 처리만 보면 기준 안인지(네트워크는 이용자 위치에 따라 다르다)
  const serverOnly = Object.entries(latency).filter(([, s]) => s.server);
  if (serverOnly.length) {
    add(`서버 처리 시간: 평균 ${AVG_MS}ms·p99 ${P99_MS}ms 이내`, serverOnly.every(([, s]) => s.server.avg <= AVG_MS && s.server.p99 <= P99_MS), serverOnly.map(([n, s]) => `${n} ${s.server.avg}/${s.server.p99}ms`).join(', '));
  }

  return { url, tools: tools.length, checks, latency };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const args = process.argv.slice(2);
  const url = args.find((a) => /^https?:\/\//.test(a));
  const opt = (k) => {
    const i = args.indexOf(k);
    return i >= 0 ? args[i + 1] : undefined;
  };
  if (!url) {
    console.error('사용법: node scripts/mcp-check.mjs <MCP 주소> [--runs 30] [--query 시범] [--call \'이름={"인수":"값"}\' …] [--json]  (회원 도구: 환경변수 MCP_CHECK_TOKEN)');
    process.exit(2);
  }
  const calls = args.flatMap((a, i) => (a === '--call' ? [args[i + 1]] : [])).map((v) => {
    const at = v.indexOf('=');
    return at < 0 ? { name: v, args: {} } : { name: v.slice(0, at), args: JSON.parse(v.slice(at + 1)) };
  });
  const result = await checkMcp(url, { runs: Number(opt('--runs') ?? 30), query: opt('--query') ?? '시범', token: process.env.MCP_CHECK_TOKEN || undefined, calls });
  if (args.includes('--json')) console.log(JSON.stringify(result, null, 2));
  else {
    console.log(`${result.url} — 도구 ${result.tools}개`);
    for (const c of result.checks) console.log(`${c.ok ? '통과' : '실패'}  ${c.name}${c.detail ? `  (${c.detail})` : ''}`);
  }
  process.exit(result.checks.every((c) => c.ok) ? 0 : 1);
}
