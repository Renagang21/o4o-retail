// 코드에서 만드는 참고 문서(API 목록·ERD). 손으로 고치지 않고 `pnpm --filter @o4o-retail/api docs:reference` 로 다시 만든다.
// 시험(test/reference.test.ts)이 저장소의 문서와 코드가 같은지 확인한다.
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';
import { is } from 'drizzle-orm';
import { PgTable as PgTableClass } from 'drizzle-orm/pg-core';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import * as schema from './db/schema/index.js';

interface Route {
  method: string;
  path: string;
  access: string;
  file: string;
}

function walk(dir: string): string[] {
  return readdirSync(dir)
    .sort()
    .flatMap((n) => {
      const p = join(dir, n);
      return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : [];
    });
}

const routeRe = /\b\w+\.(get|post|put|patch|delete)\(\s*(['"`])(\/[^'"`]*)\2/g;

/** 라우트 등록과 그 처리 코드 안의 권한 확인을 읽는다(다음 라우트 등록 전까지) */
export function collectRoutes(srcDir: string): Route[] {
  const out: Route[] = [];
  for (const file of walk(srcDir)) {
    const s = readFileSync(file, 'utf8');
    const ms = [...s.matchAll(routeRe)];
    ms.forEach((m, i) => {
      const body = s.slice(m.index, ms[i + 1]?.index ?? s.length);
      const perm = /(?:requireOrg|orgFromQuery)\(\s*\w+,\s*\w+,\s*['"]([\w.]+)['"]/.exec(body)?.[1];
      // 용도별 권한 표로 고르는 경우(예: 양식 기억 PURPOSE_PERMISSION[용도])
      const permTable = /requireOrg\(\s*\w+,\s*\w+,\s*([A-Z_]+)\[/.exec(body)?.[1];
      const work = /requireAdminWork\(\s*\w+,\s*\w+,\s*['"]([\w.]+)['"]/.exec(body)?.[1];
      const access = perm
        ? `사업체 권한 \`${perm}\``
        : work
          ? `관리 업무 \`${work}\``
        : permTable
          ? `사업체 권한(용도별 \`${permTable}\`)`
          : /requireAdminWork\(/.test(body)
          ? '관리 업무(처리 코드에서 고름)'
          : /requireActor\(|requireProfile\(|requireParticipationConsent\(/.test(body)
            ? '로그인'
            : m[3]!.startsWith('/pub/') || m[3]!.startsWith('/api/public/') || m[3] === '/health'
              ? '공개'
              : '처리 코드에서 확인';
      out.push({ method: m[1]!.toUpperCase(), path: m[3]!.replace(/\$\{[^}]+\}/g, ':param'), access, file: relative(srcDir, file) });
    });
  }
  return out.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
}

function area(path: string) {
  const p = path.split('/').filter(Boolean);
  if (p[0] === 'api') return `/api/${p[1]}${p[1] === 'org' || p[1] === 'admin' || p[1] === 'public' ? `/${(p[2] ?? '').replace(/^:.*/, '')}` : ''}`;
  return `/${p[0] ?? ''}`;
}

export function renderApiReference(srcDir: string): string {
  const routes = collectRoutes(srcDir);
  const lines = [
    '# API 목록 (코드에서 생성)',
    '',
    '> 이 문서는 `apps/api/src/reference.ts` 가 소스 코드의 라우트 등록을 읽어 만든다. 손으로 고치지 않는다.',
    '> 다시 만들기: `pnpm --filter @o4o-retail/api docs:reference`. 시험(`test/reference.test.ts`)이 코드와 같은지 확인한다.',
    '>',
    '> 접근: `사업체 권한 x` = 작업공간(X-Org-Id) 구성원 중 그 권한이 있는 역할만, `플랫폼 운영자` = 운영자 계정만,',
    '> `로그인` = 로그인한 회원, `공개` = 로그인 없이, `처리 코드에서 확인` = 인증 라이브러리·MCP·결제 알림처럼 처리 코드가 따로 확인한다.',
    '> 로그인·소셜 로그인(`/api/auth/*`)과 MCP OAuth 주소는 인증 라이브러리가 만들어 이 목록에 없다.',
    '',
    `전체 ${routes.length}개`,
  ];
  let cur = '';
  for (const r of routes) {
    const a = area(r.path);
    if (a !== cur) {
      cur = a;
      lines.push('', `## ${a}`, '', '| 방식 | 주소 | 접근 | 코드 |', '| --- | --- | --- | --- |');
    }
    lines.push(`| ${r.method} | \`${r.path}\` | ${r.access} | ${r.file} |`);
  }
  return lines.join('\n') + '\n';
}

export function renderErd(): string {
  const tables = (Object.values(schema) as unknown[])
    .filter((v): v is PgTable => is(v, PgTableClass))
    .map((t) => getTableConfig(t))
    .sort((a, b) => a.name.localeCompare(b.name));
  const lines = [
    '# ERD (코드에서 생성)',
    '',
    '> 이 문서는 `apps/api/src/reference.ts` 가 drizzle 스키마(`apps/api/src/db/schema`)를 읽어 만든다. 손으로 고치지 않는다.',
    '> 다시 만들기: `pnpm --filter @o4o-retail/api docs:reference`.',
    '',
    `테이블 ${tables.length}개. 관계선은 외래 키만 그린다(외래 키 없이 id 만 보관하는 값은 표의 열 목록에서 본다).`,
    '',
    '```mermaid',
    'erDiagram',
  ];
  const rels: string[] = [];
  for (const t of tables) {
    for (const fk of t.foreignKeys) {
      const ref = fk.reference();
      const from = getTableConfig(ref.foreignTable).name;
      const col = ref.columns.map((c) => c.name).join(',');
      rels.push(`  ${from} ||--o{ ${t.name} : "${col}"`);
    }
  }
  lines.push(...[...new Set(rels)].sort(), '```', '');
  for (const t of tables) {
    lines.push(`## ${t.name}`, '', '| 열 | 형식 | 비움 | 기본값 | 참조 |', '| --- | --- | --- | --- | --- |');
    const refs = new Map<string, string>();
    for (const fk of t.foreignKeys) {
      const ref = fk.reference();
      ref.columns.forEach((c, i) => refs.set(c.name, `${getTableConfig(ref.foreignTable).name}.${ref.foreignColumns[i]!.name}${fk.onDelete ? ` (삭제 시 ${fk.onDelete})` : ''}`));
    }
    for (const c of t.columns) {
      const def = c.hasDefault ? (c.default !== undefined ? `\`${String(typeof c.default === 'object' ? 'sql' : c.default)}\`` : '있음') : '';
      lines.push(`| ${c.name}${c.primary ? ' 🔑' : ''} | ${c.getSQLType()} | ${c.notNull ? '' : '예'} | ${def} | ${refs.get(c.name) ?? ''} |`);
    }
    const idx = t.indexes.map((i) => `${i.config.unique ? '고유 ' : ''}\`${i.config.name}\``);
    const uq = t.uniqueConstraints.map((u) => `고유 \`${u.getName()}\``);
    if (idx.length + uq.length) lines.push('', `색인: ${[...idx, ...uq].join(', ')}`);
    lines.push('');
  }
  return lines.join('\n');
}
