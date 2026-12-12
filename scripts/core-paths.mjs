// Retail Core 경로 목록(기계용). 사람용 설명·변경 규칙은 docs/architecture/RETAIL-CORE-REGISTRY-V1.md.
// 경로를 더하거나 빼면 그 문서 3장 표도 같은 PR 에서 고친다(scripts/check-structure.mjs 가 둘이 같은지 본다).
// 등급 B: 고치는 것은 자유. 계약(표 구조·API 응답·권한 의미·함수 모양)이 바뀌면 PR·CHECK 에 'Core 계약 변경'과 소비처 표를 적는다.

/** @type {{ area: string, paths: string[] }[]} */
export const CORE_AREAS = [
  {
    area: 'identity',
    paths: ['apps/api/src/auth.ts', 'apps/api/src/admin-auth.ts', 'apps/api/src/http/session-cookies.ts', 'apps/api/src/account.ts'],
  },
  {
    area: 'organization',
    paths: ['apps/api/src/http/context.ts', 'apps/api/src/http/permissions.ts', 'packages/shared/src/permissions.ts', 'apps/api/src/http/service-gate.ts', 'apps/api/src/http/coop-access.ts', 'packages/shared/src/spaces.ts', 'packages/shared/src/admin-work.ts'],
  },
  {
    area: 'policy',
    paths: ['apps/api/src/policy.ts', 'apps/api/src/contract.ts', 'packages/shared/src/legal.ts'],
  },
  {
    area: 'billing',
    paths: ['apps/api/src/billing/'],
  },
  {
    area: 'record',
    paths: ['apps/api/src/audit.ts', 'apps/api/src/notify.ts', 'apps/api/src/mail/outbox.ts', 'apps/api/src/jobs.ts'],
  },
  {
    area: 'schema',
    paths: ['apps/api/src/db/schema/', 'apps/api/drizzle/'],
  },
];

export const CORE_PATHS = CORE_AREAS.flatMap((a) => a.paths);

/** 바뀐 파일 목록에서 Core 경로에 걸리는 것만 영역별로 */
export function coreChangesOf(files) {
  const out = new Map();
  for (const f of files) {
    for (const a of CORE_AREAS) {
      if (a.paths.some((p) => (p.endsWith('/') ? f.startsWith(p) : f === p))) {
        out.set(a.area, [...(out.get(a.area) ?? []), f]);
      }
    }
  }
  return out;
}
