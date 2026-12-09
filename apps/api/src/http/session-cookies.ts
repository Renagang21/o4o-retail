import type { FastifyInstance } from 'fastify';

/*
 * 주소 공간(서비스별 서브도메인)에서 회원 로그인 쿠키는 대표 도메인 전체(Domain=o4o-retail.co.kr)에 하나만 둔다(auth.ts crossSubDomainCookies).
 * 주소 공간을 켜기 전에 대표 주소에서 만든 로그인 쿠키는 그 호스트 전용(Domain 없음)이라, 브라우저에 같은 이름의 쿠키가 둘 남을 수 있다.
 * 그러면 대표 주소는 옛 쿠키(먼저 만든 것이 앞에 온다)로 한 계정을, store.·supplier. 등은 공용 쿠키로 다른 계정을 읽는다
 * (BUG-O4O-RETAIL-STORE-ENTRY-AFTER-APPROVAL-V1: My Home 에는 매장이 보이는데 store. 에서는 ‘이용할 사업체가 없다’).
 *
 * 그래서 주소 공간이 켜져 있으면
 *  1) 같은 이름의 로그인 쿠키가 여럿 오면 이번 요청은 마지막(공용) 값만 쓴다.
 *  2) 로그인 쿠키가 오면 그 이름의 호스트 전용 쿠키를 지우라고 응답한다(Domain 없는 Max-Age=0 은 공용 쿠키에는 영향이 없다).
 * 권한 판단은 바꾸지 않는다. 관리자 로그인(admin., o4o-admin.* 쿠키)은 대상이 아니다.
 */
const SESSION_COOKIE = /^(__Secure-)?better-auth\.[a-z_]+$/;

function parse(header: string) {
  return header
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((raw) => ({ raw, name: raw.split('=', 1)[0]!.trim() }));
}

/** 같은 이름의 로그인 쿠키는 마지막 것만 남긴 Cookie 헤더와, 들어온 로그인 쿠키 이름들 */
export function dedupeSessionCookies(header: string): { header: string; names: string[] } {
  const pairs = parse(header);
  const lastIndex = new Map<string, number>();
  pairs.forEach((p, i) => SESSION_COOKIE.test(p.name) && lastIndex.set(p.name, i));
  const kept = pairs.filter((p, i) => !SESSION_COOKIE.test(p.name) || lastIndex.get(p.name) === i);
  return { header: kept.map((p) => p.raw).join('; '), names: [...lastIndex.keys()] };
}

/** 호스트 전용 쿠키만 지운다(Domain 속성 없음) */
export const clearHostOnly = (name: string) =>
  `${name}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax${name.startsWith('__Secure-') ? '; Secure' : ''}`;

export function sessionCookieHygiene(app: FastifyInstance) {
  app.addHook('onRequest', async (request) => {
    const raw = request.headers.cookie;
    if (!raw) return;
    const { header, names } = dedupeSessionCookies(raw);
    if (!names.length) return;
    request.headers.cookie = header;
    (request as unknown as { hostOnlySessionCookies?: string[] }).hostOnlySessionCookies = names;
  });
  app.addHook('onSend', async (request, reply, payload) => {
    const names = (request as unknown as { hostOnlySessionCookies?: string[] }).hostOnlySessionCookies;
    if (!names?.length) return payload;
    const prev = reply.getHeader('set-cookie');
    const list = prev === undefined ? [] : Array.isArray(prev) ? prev.map(String) : [String(prev)];
    // 이번 응답이 같은 이름을 새로 쓰면(로그인·로그아웃) 그 앞에 지우기를 둔다: 브라우저는 순서대로 적용한다
    reply.header('set-cookie', [...names.map(clearHostOnly), ...list]);
    return payload;
  });
}
