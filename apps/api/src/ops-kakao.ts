import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import type { Env } from './env.js';

/**
 * 운영자 카카오톡 알림: Kakao PlayMCP 게이트웨이의 '나에게 보내기' 도구를 운영자 본인 계정으로 부른다.
 * 약국(o4o-platform kakao-personal)의 연결 방식을 따른다: PlayMCP 에서 받은 1회용 연결 코드(OTT) → 토큰 교환 → 암호화 저장 → 만료 전 갱신.
 * Retail 전용 PlayMCP 클라이언트(PLAYMCP_KAKAO_CLIENT_ID)를 쓴다. 약국 클라이언트·키를 공유하지 않는다.
 */

export interface Grant {
  access: string;
  refresh: string;
  expires: number;
}

export class KakaoGatewayError extends Error {
  constructor(
    readonly status: number,
    readonly code = 'PLAYMCP_REQUEST_FAILED',
  ) {
    super(code);
  }
}

/** 외부 호출을 한 곳에 모은다(시험에서는 가짜로 바꾼다) */
export interface KakaoGateway {
  exchange(oneTimeToken: string): Promise<Grant>;
  refresh(previous: Grant): Promise<Grant>;
  /** 연결 확인(도구가 있는지)만 할 때는 text 없이 부른다 */
  send(access: string, text?: string): Promise<void>;
}

const issuer = new URL('https://playauth.kakao.com/playmcp');
const gateway = new URL('https://playmcp.kakao.com/mcp');

async function request(url: URL, options?: RequestInit) {
  const res = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    await res.body?.cancel();
    throw new KakaoGatewayError(res.status);
  }
  return res.json() as Promise<Record<string, any>>;
}

function grant(access: unknown, refresh: unknown, expires: number): Grant {
  if (typeof access !== 'string' || !access || typeof refresh !== 'string' || !refresh || !Number.isFinite(expires) || expires <= Date.now()) {
    throw new KakaoGatewayError(502);
  }
  return { access, refresh, expires };
}

export function createKakaoGateway(clientId: string, memoTool: string): KakaoGateway {
  return {
    async exchange(tokenValue) {
      let r;
      try {
        r = await request(new URL('/api/v1/auths/otts:exchange', gateway), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ tokenValue }),
        });
      } catch (err) {
        if (err instanceof KakaoGatewayError && [400, 401, 403, 410].includes(err.status)) throw new KakaoGatewayError(400, 'OTT_REJECTED');
        throw err;
      }
      return grant(r.accessToken?.tokenValue, r.refreshToken?.tokenValue, Date.parse(r.accessToken?.expiresAt));
    },
    async refresh(previous) {
      let endpoint: URL;
      try {
        const meta = await request(new URL('/.well-known/oauth-authorization-server/playmcp', issuer));
        endpoint = new URL(meta.token_endpoint);
        if (new URL(meta.issuer).href.replace(/\/$/, '') !== issuer.href || endpoint.origin !== issuer.origin || !meta.grant_types_supported?.includes('refresh_token')) {
          throw new Error('bad metadata');
        }
      } catch {
        throw new KakaoGatewayError(503, 'REFRESH_NOT_SUBMITTED');
      }
      const r = await request(endpoint, {
        method: 'POST',
        body: new URLSearchParams({ grant_type: 'refresh_token', client_id: clientId, refresh_token: previous.refresh }),
      });
      return grant(r.access_token, r.refresh_token ?? previous.refresh, Date.now() + Number(r.expires_in) * 1000);
    },
    async send(access, text) {
      const client = new Client({ name: 'o4o-retail-ops-alerts', version: '1.0.0' });
      const transport = new StreamableHTTPClientTransport(gateway, {
        requestInit: { headers: { authorization: `Bearer ${access}` }, redirect: 'error' },
        fetch: async (input, init) => {
          const res = await fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(8000) });
          if (res.status === 401) {
            await res.body?.cancel();
            throw new KakaoGatewayError(401, 'GATEWAY_AUTH_REJECTED');
          }
          return res;
        },
      });
      try {
        await client.connect(transport, { timeout: 8000 });
        let cursor: string | undefined;
        let tool;
        for (let i = 0; i < 10; i++) {
          const page = await client.listTools(cursor ? { cursor } : undefined, { timeout: 8000 });
          tool = page.tools.find((t) => t.name === memoTool);
          cursor = page.nextCursor;
          if (tool || !cursor) break;
        }
        if (!tool) throw new KakaoGatewayError(422, 'MEMO_TOOL_MISSING');
        if ((tool.inputSchema.properties?.message as { type?: string } | undefined)?.type !== 'string') throw new KakaoGatewayError(503, 'MEMO_TOOL_CHANGED');
        if (text === undefined) return;
        const out = await client.callTool({ name: tool.name, arguments: { message: text } }, undefined, { timeout: 8000 });
        if (out.isError) throw new KakaoGatewayError(502, 'MEMO_SEND_FAILED');
      } finally {
        await client.close().catch(() => undefined);
      }
    },
  };
}

/** 켜져 있을 때만 게이트웨이를 만든다(클라이언트 ID·도구 이름·암호화 키가 모두 있어야 함) */
export function kakaoFromEnv(env: Env): KakaoGateway | null {
  return env.PLAYMCP_KAKAO_CLIENT_ID && env.PLAYMCP_KAKAO_MEMO_TOOL && env.BILLING_ENCRYPTION_KEY
    ? createKakaoGateway(env.PLAYMCP_KAKAO_CLIENT_ID, env.PLAYMCP_KAKAO_MEMO_TOOL)
    : null;
}

/** 운영자 토큰 암호화: 결제 암호화 키에서 용도별 키를 따로 만든다. 사용자 ID 를 묶어(AAD) 다른 행으로 옮기면 풀리지 않는다 */
export function createGrantBox(hexKey: string) {
  const key = Buffer.from(hkdfSync('sha256', Buffer.from(hexKey, 'hex'), 'o4o-retail-ops-kakao', 'playmcp-v1', 32));
  return {
    seal(userId: string, g: Grant) {
      const iv = randomBytes(12);
      const c = createCipheriv('aes-256-gcm', key, iv);
      c.setAAD(Buffer.from(userId));
      const data = Buffer.concat([c.update(JSON.stringify(g)), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), data]).toString('base64url');
    },
    open(userId: string, sealed: string): Grant {
      const raw = Buffer.from(sealed, 'base64url');
      const d = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
      d.setAAD(Buffer.from(userId));
      d.setAuthTag(raw.subarray(12, 28));
      return JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString());
    },
  };
}
export type GrantBox = ReturnType<typeof createGrantBox>;

/** 카카오 메모 한 건(200자): 제목 + 줄바꿈 + 링크 */
export function memoText(title: string, link: string) {
  const plain = title.replace(/[\r\n\t]+/g, ' ').trim();
  let prefix = plain.slice(0, Math.max(1, 200 - link.length - 1));
  if (/[\uD800-\uDBFF]$/.test(prefix)) prefix = prefix.slice(0, -1);
  return `${prefix}\n${link}`;
}
