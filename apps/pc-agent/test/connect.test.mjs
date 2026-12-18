import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const realFetch = globalThis.fetch;
const home = await mkdtemp(join(tmpdir(), 'agent-connect-'));
process.env.O4O_AGENT_HOME = home;
process.env.O4O_AGENT_DEV_ORIGINS = 'http://127.0.0.1:4173';
const { dropConnection, loadConnections, pair, pairAnyService } = await import('../agent.mjs');
const { serverAllowed, serviceOf, startLocalWindow } = await import('../local.mjs');
const { buildSetup, extractSetup } = await import('../scripts/setup.mjs');

/** 서버 흉내: 주소별로 맞는 코드만 받는다 */
function fakeServers(valid) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const u = new URL(url);
    const body = JSON.parse(init.body);
    calls.push({ origin: u.origin, path: u.pathname, body });
    if (valid[u.origin] === body.code) {
      return new Response(JSON.stringify({ deviceId: `dev-${u.hostname}`, credential: `cred-${u.hostname}` }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify({ error: { code: 'PC_CODE_INVALID', message: '연결 코드가 맞지 않거나 시간이 지났습니다.' } }), { status: 400, headers: { 'content-type': 'application/json' } });
  };
  return calls;
}

test('서비스 주소 판단: https 서비스 도메인(하위 포함)과 시험 주소만, 서버도 같은 서비스여야 한다', () => {
  assert.equal(serviceOf('https://o4o-retail.co.kr'), 'o4o-retail.co.kr');
  assert.equal(serviceOf('https://www.retailtok.co.kr'), 'retailtok.co.kr');
  assert.equal(serviceOf('http://o4o-retail.co.kr'), null);
  assert.equal(serviceOf('https://o4o-retail.co.kr:8443'), null);
  assert.equal(serviceOf('https://evil-o4o-retail.co.kr'), null);
  assert.equal(serviceOf('https://o4o-retail.co.kr.evil.com'), null);
  assert.equal(serviceOf(undefined), null);
  assert.equal(serviceOf('http://127.0.0.1:4173'), 'http://127.0.0.1:4173');
  assert.equal(serverAllowed('https://retailtok.co.kr', 'https://retailtok.co.kr'), true);
  assert.equal(serverAllowed('https://retailtok.co.kr', 'https://o4o-retail.co.kr'), false);
  assert.equal(serverAllowed('https://evil.example', 'https://o4o-retail.co.kr'), false);
});

test('0.5 설치본의 한 서버 설정을 연결 목록으로 옮기고, 같은 서버 연결만 바꾼다(두 서비스가 서로 지우지 않음)', async () => {
  await writeFile(join(home, 'config.json'), JSON.stringify({ server: 'https://o4o-retail.co.kr/', deviceId: 'old-dev', folders: { 상품: 'C:\\x' } }));
  await writeFile(join(home, 'credential'), 'old-cred\n');
  let list = await loadConnections();
  assert.deepEqual(list, [{ server: 'https://o4o-retail.co.kr', deviceId: 'old-dev', credential: 'old-cred' }]);
  const config = JSON.parse(await readFile(join(home, 'config.json'), 'utf8'));
  assert.equal(config.server, undefined);
  assert.deepEqual(config.folders, { 상품: 'C:\\x' });
  await assert.rejects(readFile(join(home, 'credential')));

  fakeServers({ 'https://retailtok.co.kr': 'RTOK2345' });
  await pair({ server: 'https://retailtok.co.kr', code: 'RTOK2345', name: '계산대' });
  list = await loadConnections();
  assert.deepEqual(list.map((c) => [c.server, c.credential]), [
    ['https://o4o-retail.co.kr', 'old-cred'],
    ['https://retailtok.co.kr', 'cred-retailtok.co.kr'],
  ]);

  fakeServers({ 'https://o4o-retail.co.kr': 'ABCD2345' });
  await pair({ server: 'https://o4o-retail.co.kr', code: 'ABCD2345' });
  list = await loadConnections();
  assert.deepEqual(list.map((c) => [c.server, c.credential]), [
    ['https://retailtok.co.kr', 'cred-retailtok.co.kr'],
    ['https://o4o-retail.co.kr', 'cred-o4o-retail.co.kr'],
  ]);

  await dropConnection('https://o4o-retail.co.kr');
  assert.deepEqual((await loadConnections()).map((c) => c.server), ['https://retailtok.co.kr']);
});

test('설치 창에서 코드만 넣으면 맞는 서비스를 찾아 연결한다', async () => {
  const calls = fakeServers({ 'https://retailtok.co.kr': 'WXYZ6789' });
  const r = await pairAnyService({ code: 'WXYZ6789', name: 'PC' });
  assert.equal(r.server, 'https://retailtok.co.kr');
  assert.deepEqual(calls.map((c) => c.origin), ['https://o4o-retail.co.kr', 'https://retailtok.co.kr']);
  fakeServers({});
  await assert.rejects(pairAnyService({ code: 'NONE2345', name: 'PC' }), (e) => e.code === 'PC_CODE_INVALID');
});

test('연결 창구: 허용 주소에서만 답하고, 일회용 값과 같은 서비스 서버가 있어야 연결 코드를 건넨다', async () => {
  const paired = [];
  const win = await startLocalWindow({
    agentVersion: '0.6.0',
    deviceOf: async (s) => (s === 'retailtok.co.kr' ? 'dev-1' : null),
    onPair: async (p) => {
      if (p.code === 'BADC0DE1') throw Object.assign(new Error('연결 코드가 맞지 않습니다.'), { code: 'PC_CODE_INVALID' });
      paired.push(p);
    },
    log: () => {},
    port: 0,
  });
  const base = `http://127.0.0.1:${win.address().port}`;
  try {
    const origin = 'https://o4o-retail.co.kr';
    assert.equal((await realFetch(`${base}/health`)).status, 403);
    assert.equal((await realFetch(`${base}/health`, { headers: { origin: 'https://evil.example' } })).status, 403);

    const pre = await realFetch(`${base}/pair`, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-private-network': 'true' } });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-origin'), origin);
    assert.equal(pre.headers.get('access-control-allow-private-network'), 'true');

    const h = await (await realFetch(`${base}/health`, { headers: { origin } })).json();
    assert.equal(h.ok, true);
    assert.equal(h.connected, false);
    const h2 = await (await realFetch(`${base}/health`, { headers: { origin: 'https://retailtok.co.kr' } })).json();
    assert.equal(h2.connected, true);
    assert.equal(h2.deviceId, 'dev-1');

    const post = (body, o = origin) => realFetch(`${base}/pair`, { method: 'POST', headers: { origin: o, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    // 다른 서비스 서버로 묶으려 하면 거절
    let r = await post({ nonce: h.nonce, server: 'https://retailtok.co.kr', code: 'ABCD2345' });
    assert.equal(r.status, 403);
    // 일회용 값은 한 번만
    r = await post({ nonce: h.nonce, server: origin, code: 'ABCD2345' });
    assert.equal((await r.json()).code, 'BAD_NONCE');
    const fresh = async () => (await (await realFetch(`${base}/health`, { headers: { origin } })).json()).nonce;
    r = await post({ nonce: await fresh(), server: origin, code: 'abcd2345' });
    assert.deepEqual(await r.json(), { ok: true });
    assert.deepEqual(paired, [{ server: origin, code: 'ABCD2345' }]);
    r = await post({ nonce: await fresh(), server: origin, code: 'BADC0DE1' });
    assert.equal((await r.json()).code, 'PC_CODE_INVALID');
    r = await realFetch(`${base}/pair`, { method: 'POST', headers: { origin, 'content-type': 'text/plain' }, body: '{}' });
    assert.equal(r.status, 415);
  } finally {
    win.close();
  }
});

test('설치 파일(.cmd): 한 번 실행하는 머리말 뒤에 연결 프로그램 묶음을 그대로 싣는다', () => {
  const zip = Buffer.from([0x50, 0x4b, 3, 4, ...Array.from({ length: 5000 }, (_, i) => i % 256)]);
  const setup = buildSetup(zip);
  const head = setup.subarray(0, 200).toString('latin1');
  assert.match(head, /^@echo off\r\n/);
  assert.ok(extractSetup(setup).equals(zip));
});
