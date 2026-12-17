import { legacySpaceHosts, spaceKeys, spaceOrigin, type SiteInfo, type SpaceKey } from '@o4o-retail/shared';
import { publicOrigin, webOrigin, type Env } from '../env.js';

/** 모두의 AI용 매장 서비스 출처(retailtok.co.kr). 설정하지 않으면 null */
export const retailtokOrigin = (env: Env) => env.RETAILTOK_ORIGIN?.replace(/\/$/, '') ?? null;

/**
 * 대표 주소·공간 주소·공개 주소. SPACES_ENABLED 가 꺼져 있으면 spaces 는 null(한 주소 체계).
 * 'admin' 이면 운영 관리만 admin. 으로 나누고, 업무 공간은 모두 대표 주소다(retailtok, 대표자 결정 2026-12-16).
 */
export function siteInfo(env: Env): SiteInfo {
  const apex = webOrigin(env).replace(/\/$/, '');
  const spaces =
    env.SPACES_ENABLED === 'false'
      ? null
      : (Object.fromEntries(
          spaceKeys.map((k) => [k, env.SPACES_ENABLED === 'true' || k === 'admin' ? spaceOrigin(apex, k) : apex]),
        ) as Record<SpaceKey, string>);
  return { service: env.APP_SERVICE, apex, publicOrigin: publicOrigin(env), spaces, offSpaces: spaces ? [...env.SPACES_OFF] : [] };
}

/** 화면·인증이 받아들이는 출처 전체(대표 주소 + WEB_ORIGINS 나머지 + 공간 주소) */
export function appOrigins(env: Env): string[] {
  const site = siteInfo(env);
  const base = env.WEB_ORIGINS.split(',').map((s) => s.trim().replace(/\/$/, ''));
  const spaceOrigins = site.spaces ? spaceKeys.filter((k) => !site.offSpaces.includes(k)).map((k) => site.spaces![k]) : [];
  return [...new Set([...base, ...spaceOrigins])];
}

/** 요청 호스트가 어느 공간인지. 대표 주소는 'apex', 알 수 없으면 null */
export function spaceOfHost(site: SiteInfo, host: string): SpaceKey | 'apex' | null {
  const h = host.toLowerCase();
  if (h === new URL(site.apex).host) return 'apex';
  if (!site.spaces) return null;
  for (const k of spaceKeys) if (!site.offSpaces.includes(k) && h === new URL(site.spaces[k]).host) return k;
  return null;
}

/** 옛 공간 주소(funding.<대표>)면 그 공간의 지금 주소. 공간을 나누지 않는 체계(retailtok)에서는 없다 */
export function legacySpaceOrigin(site: SiteInfo, host: string): string | null {
  if (!site.spaces) return null;
  const h = host.toLowerCase();
  const apexHost = new URL(site.apex).host;
  if (!h.endsWith(`.${apexHost}`)) return null;
  const key = legacySpaceHosts[h.slice(0, -apexHost.length - 1)];
  return key && !site.offSpaces.includes(key) && site.spaces[key] !== site.apex ? site.spaces[key] : null;
}
