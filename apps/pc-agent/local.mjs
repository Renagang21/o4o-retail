/*
 * 이 PC 연결 창구(약국 O4O local-agent 의 한 번 연결 방식 계승, 단순화).
 *
 * 웹 화면(같은 PC 의 브라우저)이 설치된 연결 프로그램을 찾고, 화면에서 받은 일회용 연결 코드를 건네
 * 사람이 코드를 입력하지 않고 연결한다.
 *  - 127.0.0.1 에만 연다(같은 공유기의 다른 PC 에서 보이지 않음). 고정 포트 47831(약국 47821 과 겹치지 않음).
 *  - 창구는 GET /health(실행 중인지·이 서비스에 연결된 PC 번호)와 POST /pair(연결 코드 건네기) 둘뿐이다.
 *    파일·창·명령에 닿는 길은 없다.
 *  - 브라우저가 보내는 Origin 이 O4O Retail·retailtok 주소(하위 주소 포함, https)일 때만 답한다.
 *    연결할 서버도 같은 서비스 주소여야 한다(다른 사이트가 이 PC 를 자기 서버에 묶지 못함).
 *  - /pair 는 /health 에서 받은 일회용 값(nonce, 2분)과 JSON 본문이 있어야 한다.
 *  - 시험 환경만 O4O_AGENT_DEV_ORIGINS(쉼표로 구분한 정확한 주소)로 주소를 더한다.
 */
import http from 'node:http';
import { randomUUID } from 'node:crypto';

export const LOCAL_PORT = Number(process.env.O4O_AGENT_LOCAL_PORT) || 47831;
export const SERVICE_DOMAINS = ['o4o-retail.co.kr', 'retailtok.co.kr'];
const NONCE_TTL_MS = 120_000;
const MAX_BODY = 2048;

const devOrigins = () =>
  (process.env.O4O_AGENT_DEV_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

/** 주소가 어느 서비스인지(서비스 도메인, 시험 주소는 그 주소 자체). 아니면 null */
export function serviceOf(origin) {
  if (typeof origin !== 'string') return null;
  if (devOrigins().includes(origin)) return origin;
  let u;
  try {
    u = new URL(origin);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.port || u.origin !== origin) return null;
  return SERVICE_DOMAINS.find((d) => u.hostname === d || u.hostname.endsWith(`.${d}`)) ?? null;
}

/** 이 화면(origin)이 이 서버로 연결을 요청해도 되는가: 둘 다 같은 서비스 */
export const serverAllowed = (origin, server) => {
  const s = serviceOf(origin);
  return !!s && s === serviceOf(server);
};

function nonceStore() {
  const issued = new Map();
  return {
    issue() {
      const now = Date.now();
      for (const [v, exp] of issued) if (exp < now) issued.delete(v);
      const v = randomUUID();
      issued.set(v, now + NONCE_TTL_MS);
      return v;
    },
    consume(v) {
      const exp = issued.get(v);
      issued.delete(v);
      return exp !== undefined && exp >= Date.now();
    },
  };
}

/**
 * 창구를 연다. 이미 다른 연결 프로그램이 같은 포트를 쓰고 있으면 null(업무 연결은 그대로 계속한다).
 * @param {{ agentVersion: string, deviceOf: (service: string) => Promise<string | null>, onPair: (p: { server: string, code: string }) => Promise<void>, log: (m: string) => void }} o
 */
export function startLocalWindow({ agentVersion, deviceOf, onPair, log, port = LOCAL_PORT }) {
  const nonces = nonceStore();
  const send = (res, status, body, origin) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...(origin ? { 'access-control-allow-origin': origin, vary: 'Origin' } : {}) });
    res.end(JSON.stringify(body));
  };
  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    const path = (req.url ?? '/').split('?')[0];
    const service = serviceOf(origin);
    if (req.method === 'OPTIONS') {
      if (!service) return res.writeHead(403).end();
      return res
        .writeHead(204, {
          'access-control-allow-origin': origin,
          'access-control-allow-methods': 'GET, POST',
          'access-control-allow-headers': 'content-type',
          'access-control-max-age': '600',
          vary: 'Origin',
          // 브라우저(Chrome)의 사설망 접근 확인: https 화면이 이 PC(127.0.0.1)를 부를 때 묻는다
          ...(req.headers['access-control-request-private-network'] === 'true' ? { 'access-control-allow-private-network': 'true' } : {}),
        })
        .end();
    }
    // 브라우저는 항상 Origin 을 보낸다. 없거나 허용 주소가 아니면 답하지 않는다
    if (!service) return send(res, 403, { ok: false, code: 'ORIGIN_NOT_ALLOWED' });
    try {
      if (req.method === 'GET' && path === '/health') {
        // deviceId: 이 서비스에 연결된 PC 번호(화면이 '이미 이 사업체에 연결됨'을 알아보는 데만 쓴다)
        const deviceId = await deviceOf(service);
        return send(res, 200, { ok: true, agentVersion, connected: !!deviceId, deviceId, nonce: nonces.issue() }, origin);
      }
      if (req.method === 'POST' && path === '/pair') {
        if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return send(res, 415, { ok: false, code: 'BAD_REQUEST' }, origin);
        let size = 0;
        const chunks = [];
        for await (const c of req) {
          size += c.length;
          if (size > MAX_BODY) return send(res, 413, { ok: false, code: 'BAD_REQUEST' }, origin);
          chunks.push(c);
        }
        let body;
        try {
          body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } catch {
          return send(res, 400, { ok: false, code: 'BAD_REQUEST' }, origin);
        }
        const code = typeof body?.code === 'string' ? body.code.trim().toUpperCase() : '';
        if (typeof body?.nonce !== 'string' || !/^[A-Z0-9]{8}$/.test(code) || typeof body?.server !== 'string') return send(res, 400, { ok: false, code: 'BAD_REQUEST' }, origin);
        if (!nonces.consume(body.nonce)) return send(res, 403, { ok: false, code: 'BAD_NONCE' }, origin);
        if (!serverAllowed(origin, body.server)) return send(res, 403, { ok: false, code: 'SERVER_NOT_ALLOWED' }, origin);
        try {
          await onPair({ server: body.server, code });
          log(`웹 화면에서 연결했습니다: ${body.server}`);
          return send(res, 200, { ok: true }, origin);
        } catch (e) {
          // 연결 코드 값은 남기지 않는다
          log(`웹 화면 연결 실패: ${e.message}`);
          return send(res, 400, { ok: false, code: e.code ?? 'PAIR_FAILED', message: String(e.message ?? '').slice(0, 200) }, origin);
        }
      }
      return send(res, 404, { ok: false, code: 'NOT_FOUND' }, origin);
    } catch (e) {
      log(`연결 창구 오류: ${e.message}`);
      return send(res, 500, { ok: false, code: 'AGENT_ERROR' }, origin);
    }
  });
  return new Promise((resolve) => {
    server.once('error', (e) => {
      log(e.code === 'EADDRINUSE' ? `이 PC 연결 창구(${port})를 다른 프로그램이 쓰고 있어 웹 화면 자동 연결은 쉽니다.` : `이 PC 연결 창구를 열지 못했습니다: ${e.message}`);
      resolve(null);
    });
    // 127.0.0.1 에만 연다 — 0.0.0.0 으로 바꾸지 않는다
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}
