import { and, eq } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import type { Db } from './db/client.js';
import { organizations, storeSites } from './db/schema/index.js';

/*
 * IndexNow: 매장 홈페이지가 바뀌면 검색엔진(Bing·Naver·Yandex 등 IndexNow 참여 엔진)에 "이 주소가 바뀌었다"고 알린다.
 * - 경영자는 아무것도 하지 않는다. 게시·되돌리기·홈페이지 설정·소식 노출·상품 변경 때 업무 코드가 announceStore 를 부른다.
 * - 보내고 잊는다: 1분 동안 모아 한 번에 보내고, 실패해도 로그만 남긴다(업무 처리·응답에 영향 없음). 작업 서버·저장 없음.
 * - 운영(https 공개 주소)에서만 켠다. 시험(sandbox) 사업체는 알리지 않는다.
 * - 키는 기존 비밀값에서 만들어 저장하지 않는다. 공개 주소 /<키>.txt 로 낸다(엔진이 소유 확인).
 */
const ENDPOINT = 'https://api.indexnow.org/indexnow';
const BATCH_MS = 60_000;
const TIMEOUT_MS = 5_000;

type Log = { warn: (obj: unknown, msg: string) => void };
interface Config {
  db: Db;
  key: string;
  publicOrigin: string;
  fetch: typeof fetch;
  log: Log;
  batchMs: number;
}
let cfg: Config | null = null;
const pending = new Set<string>();
let timer: NodeJS.Timeout | null = null;

export const indexNowKeyOf = (secret: string) => createHash('sha256').update(`o4o-indexnow:${secret}`).digest('hex').slice(0, 32);

/** 키 파일 내용(엔진이 /<키>.txt 로 확인). 꺼져 있으면 null */
export const indexNowKey = () => cfg?.key ?? null;

export function configureIndexNow(o: { db: Db; secret: string; publicOrigin: string; enabled: boolean; log: Log; fetch?: typeof fetch; batchMs?: number }) {
  if (timer) clearTimeout(timer);
  timer = null;
  pending.clear();
  cfg = o.enabled
    ? { db: o.db, key: indexNowKeyOf(o.secret), publicOrigin: o.publicOrigin, fetch: o.fetch ?? fetch, log: o.log, batchMs: o.batchMs ?? BATCH_MS }
    : null;
}

/** 이 매장의 공개 홈페이지 주소들이 바뀌었다(보내기 예약만 하고 바로 돌아온다) */
export function announceStore(orgId: string) {
  if (!cfg) return;
  pending.add(orgId);
  if (!timer) {
    timer = setTimeout(() => void flushIndexNow(), cfg.batchMs);
    timer.unref();
  }
}

/** 모아 둔 매장 주소를 보낸다. 시험에서 바로 부를 수 있다 */
export async function flushIndexNow() {
  timer = null;
  const c = cfg;
  if (!c || !pending.size) return;
  const orgIds = [...pending];
  pending.clear();
  try {
    const urls: string[] = [];
    for (const orgId of orgIds) {
      const [s] = await c.db
        .select({ slug: storeSites.slug, published: storeSites.published })
        .from(storeSites)
        .innerJoin(organizations, eq(organizations.id, storeSites.orgId))
        .where(and(eq(storeSites.orgId, orgId), eq(organizations.sandbox, false)));
      if (!s) continue;
      // 꺼진 홈페이지도 알린다(엔진이 410 을 보고 빨리 내린다)
      for (const p of s.published?.pages.map((x) => x.path) ?? ['']) urls.push(`${c.publicOrigin}/pub/h/${s.slug}${p ? `/${p}` : ''}`);
    }
    if (!urls.length) return;
    const res = await c.fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host: new URL(c.publicOrigin).host, key: c.key, keyLocation: `${c.publicOrigin}/${c.key}.txt`, urlList: urls.slice(0, 10_000) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok && res.status !== 202) c.log.warn({ status: res.status }, 'indexnow rejected');
  } catch (err) {
    c.log.warn({ err }, 'indexnow failed');
  }
}
