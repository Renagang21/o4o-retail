import { spaceKeys, spaceOrigin, type SiteInfo, type SpaceKey } from '@o4o-retail/shared';
import { publicOrigin, webOrigin, type Env } from '../env.js';

/** 모두의 AI용 매장 서비스 출처(retailtok.co.kr). 설정하지 않으면 null */
export const retailtokOrigin = (env: Env) => env.RETAILTOK_ORIGIN?.replace(/\/$/, '') ?? null;

/** 대표 주소·공간 주소·공개 주소. SPACES_ENABLED 가 꺼져 있으면 spaces 는 null(한 주소 체계) */
export function siteInfo(env: Env): SiteInfo {
  const apex = webOrigin(env).replace(/\/$/, '');
  const spaces =
    env.SPACES_ENABLED === 'true'
      ? (Object.fromEntries(spaceKeys.map((k) => [k, spaceOrigin(apex, k)])) as Record<SpaceKey, string>)
      : null;
  return { service: env.APP_SERVICE, apex, publicOrigin: publicOrigin(env), spaces };
}

/** 화면·인증이 받아들이는 출처 전체(대표 주소 + WEB_ORIGINS 나머지 + 공간 주소) */
export function appOrigins(env: Env): string[] {
  const site = siteInfo(env);
  const base = env.WEB_ORIGINS.split(',').map((s) => s.trim().replace(/\/$/, ''));
  return [...new Set([...base, ...(site.spaces ? Object.values(site.spaces) : [])])];
}

/** 요청 호스트가 어느 공간인지. 대표 주소는 'apex', 알 수 없으면 null */
export function spaceOfHost(site: SiteInfo, host: string): SpaceKey | 'apex' | null {
  const h = host.toLowerCase();
  if (h === new URL(site.apex).host) return 'apex';
  if (!site.spaces) return null;
  for (const k of spaceKeys) if (h === new URL(site.spaces[k]).host) return k;
  return null;
}
