/*
 * 업무 지식 Markdown → 프로그램 자료 변환기 (WO-O4O-RETAIL-MD-WORK-GUIDE-CORE-V1).
 * - 원본: src/ai/guides/*.md (업무 하나에 파일 하나, '_' 로 시작하는 파일은 공통 안내)
 * - 결과: src/ai/knowledge.generated.ts (직접 고치지 않는다. `pnpm --filter @o4o-retail/api knowledge:gen`)
 * - 시험(knowledge-md.test.ts)이 원본과 결과가 같은지, 적힌 도구·오류 코드가 실제로 있는지 확인한다.
 * 형식은 좁게 정한다: 머리말(--- key: value ---), '# 제목', '## 칸' 과 그 아래 목록(1. 또는 -) 또는 글.
 * 모르는 칸·빈 칸은 오류로 멈춘다(글이 조용히 빠지지 않게).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export interface MdDoc {
  file: string;
  meta: Record<string, string>;
  title: string;
  /** '## 칸 이름' → 그 아래 줄들(앞뒤 빈 줄 제거) */
  sections: Map<string, string[]>;
}

/** 업무 안내의 칸: Markdown 제목 → 도구 결과의 이름. 'send: false' 는 원본에만 두고 AI 에게 보내지 않는다 */
export const GUIDE_SECTIONS = [
  { heading: '목적', key: 'purpose' },
  { heading: '대표 요청', key: 'requests', send: false },
  { heading: '진행 순서', key: 'steps' },
  { heading: '주의', key: 'cautions' },
  { heading: '사용자 확인', key: 'confirm' },
  { heading: '상태 정보', key: 'state' },
  { heading: '결과 설명', key: 'results' },
  { heading: '다음 업무', key: 'next' },
  { heading: '오류 대응', key: 'errors' },
  { heading: '지원하지 않음', key: 'unsupported' },
  { heading: '웹 화면', key: 'screens' },
] as const;

export function parseMd(file: string, text: string): MdDoc {
  const lines = text.replace(/\r\n/g, '\n').replace(/<!--[\s\S]*?-->\n?/g, '').split('\n');
  const meta: Record<string, string> = {};
  let i = 0;
  if (lines[0] === '---') {
    for (i = 1; i < lines.length && lines[i] !== '---'; i++) {
      const m = /^([a-z]+):\s*(.*)$/.exec(lines[i]!);
      if (!m) throw new Error(`${file}: 머리말 줄 형식이 아닙니다: ${lines[i]}`);
      meta[m[1]!] = m[2]!.trim();
    }
    if (i >= lines.length) throw new Error(`${file}: 머리말이 닫히지 않았습니다`);
    i++;
  }
  let title = '';
  const sections = new Map<string, string[]>();
  let current: string[] | null = null;
  for (; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.startsWith('# ')) {
      if (title) throw new Error(`${file}: '# 제목' 은 하나만 둡니다`);
      title = line.slice(2).trim();
    } else if (line.startsWith('## ')) {
      const name = line.slice(3).trim();
      if (sections.has(name)) throw new Error(`${file}: '## ${name}' 이 두 번 있습니다`);
      current = [];
      sections.set(name, current);
    } else if (current) current.push(line);
    else if (line.trim()) throw new Error(`${file}: 제목·칸 밖에 글이 있습니다: ${line}`);
  }
  if (!title) throw new Error(`${file}: '# 제목' 이 없습니다`);
  for (const [name, body] of sections) {
    while (body.length && !body[0]!.trim()) body.shift();
    while (body.length && !body.at(-1)!.trim()) body.pop();
    if (!body.length) throw new Error(`${file}: '## ${name}' 이 비었습니다`);
  }
  return { file, meta, title, sections };
}

/** 목록 칸(1. … 또는 - …) → 항목 배열. 항목은 한 줄로 쓴다(줄바꿈 없는 문장) */
export function listItems(doc: MdDoc, name: string): string[] {
  const body = doc.sections.get(name);
  if (!body) return [];
  return body
    .filter((l) => l.trim())
    .map((l) => {
      const m = /^(?:\d+\.|-) (.+)$/.exec(l);
      if (!m) throw new Error(`${doc.file}: '## ${name}' 의 줄은 '1. ' 또는 '- ' 로 시작합니다: ${l}`);
      return m[1]!;
    });
}

/** '- 열쇠: 글' 목록 → { 열쇠: 글 } */
export function keyedItems(doc: MdDoc, name: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const item of listItems(doc, name)) {
    const m = /^([A-Z0-9_]+): (.+)$/.exec(item);
    if (!m) throw new Error(`${doc.file}: '## ${name}' 의 줄은 '- 코드: 안내' 모양입니다: ${item}`);
    if (out[m[1]!]) throw new Error(`${doc.file}: '${m[1]}' 이 두 번 있습니다`);
    out[m[1]!] = m[2]!;
  }
  return out;
}

/** 글 칸 → 줄바꿈으로 이은 글 그대로 */
export const textOf = (doc: MdDoc, name: string) => {
  const body = doc.sections.get(name);
  if (!body) throw new Error(`${doc.file}: '## ${name}' 이 없습니다`);
  return body.join('\n');
};

export interface GuideDoc {
  topic: string;
  /** external: 외부 AI(get_work_guide)와 내장 AI. internal: 내장 AI(O4O 화면 안)만 */
  audience: 'external' | 'internal';
  order: number;
  /** 이 업무에서 쓰는 외부 AI 도구(오류가 나면 이 업무의 '오류 대응'을 붙인다) */
  tools: string[];
  guide: Record<string, string | string[]>;
  /** 오류 코드 → 이 업무에서의 안내 */
  errors: Record<string, string>;
}

export function guideOf(doc: MdDoc): GuideDoc {
  const known = new Set<string>(GUIDE_SECTIONS.map((s) => s.heading));
  for (const name of doc.sections.keys()) if (!known.has(name)) throw new Error(`${doc.file}: 모르는 칸 '## ${name}' (쓸 수 있는 칸: ${[...known].join(', ')})`);
  const { topic, for: audience = 'external', order, tools = '' } = doc.meta;
  if (!topic || !/^[a-z_]+$/.test(topic)) throw new Error(`${doc.file}: 머리말 topic 이 없거나 형식이 다릅니다`);
  if (audience !== 'external' && audience !== 'internal') throw new Error(`${doc.file}: 머리말 for 는 external 또는 internal`);
  if (!order || !/^\d+$/.test(order)) throw new Error(`${doc.file}: 머리말 order 는 숫자`);
  if (!doc.sections.has('진행 순서')) throw new Error(`${doc.file}: '## 진행 순서' 가 필요합니다`);
  const guide: Record<string, string | string[]> = { title: doc.title };
  for (const s of GUIDE_SECTIONS) {
    if (!doc.sections.has(s.heading) || ('send' in s && !s.send) || s.key === 'errors') continue;
    guide[s.key] = listItems(doc, s.heading);
  }
  if (!guide.cautions) throw new Error(`${doc.file}: '## 주의' 가 필요합니다`);
  return {
    topic,
    audience,
    order: Number(order),
    tools: tools ? tools.split(',').map((t) => t.trim()) : [],
    guide,
    errors: keyedItems(doc, '오류 대응'),
  };
}

export function readGuideDir(dir: string): MdDoc[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.md') && f !== 'README.md')
    .sort()
    .map((f) => parseMd(f, readFileSync(join(dir, f), 'utf8')));
}

/** 원본 전체 → 생성 파일 글. 같은 원본이면 늘 같은 글(시험이 비교한다) */
export function renderKnowledge(docs: MdDoc[]): string {
  const byFile = new Map(docs.map((d) => [d.file, d]));
  const need = (f: string) => {
    const d = byFile.get(f);
    if (!d) throw new Error(`공통 안내 ${f} 가 없습니다`);
    return d;
  };
  const guides = docs.filter((d) => !d.file.startsWith('_')).map(guideOf);
  const seen = new Set<string>();
  for (const g of guides) {
    if (seen.has(g.topic)) throw new Error(`업무 ${g.topic} 이 두 번 있습니다`);
    seen.add(g.topic);
  }
  guides.sort((a, b) => a.order - b.order || a.topic.localeCompare(b.topic));
  const pick = (aud: GuideDoc['audience']) => Object.fromEntries(guides.filter((g) => g.audience === aud).map((g) => [g.topic, g.guide]));
  const errorsDoc = need('_errors.md');
  const instr = need('_mcp-instructions.md');
  const internal = need('_internal-ai.md');
  const statusNext = keyedItems(errorsDoc, 'HTTP 상태');
  const j = (v: unknown) => JSON.stringify(v, null, 2);
  return `// 생성 파일 — 직접 고치지 마세요. 원본: src/ai/guides/*.md
// 다시 만들기: pnpm --filter @o4o-retail/api knowledge:gen (시험 knowledge-md.test.ts 가 원본과 같은지 확인)
/* eslint-disable */

/** 외부 AI(get_work_guide)와 내장 AI 에 주는 업무 안내 */
export const workGuides = ${j(pick('external'))} as const;

/** 내장 AI(O4O 화면 안)에만 주는 업무 안내 */
export const internalGuides = ${j(pick('internal'))} as const;

/** 업무별 도구(오류가 나면 그 업무의 오류 대응을 붙인다) */
export const guideTools: Record<string, readonly string[]> = ${j(Object.fromEntries(guides.map((g) => [g.topic, g.tools])))};

/** 업무별 오류 대응(오류 코드 → 안내) */
export const guideErrors: Record<string, Record<string, string>> = ${j(Object.fromEntries(guides.filter((g) => Object.keys(g.errors).length).map((g) => [g.topic, g.errors])))};

/** 오류 코드 → 사용자가 할 다음 조치(업무 함수가 nextAction 을 적지 않았을 때) */
export const errorRecovery: Record<string, string> = ${j(keyedItems(errorsDoc, '오류 코드'))};

/** HTTP 상태 → 외부 AI 기본 다음 조치(오류 코드별 안내도 없을 때) */
export const statusNext: Record<string, string> = ${j(statusNext)};

/** 외부 AI 연결 안내(MCP instructions). pc 는 PC 도구가 있는 연결에만 넣는다. common 은 공통 묶음 17개용, commonPc 는 공통 20개(unified)의 PC 칸 */
export const mcpInstructions = ${j({ base: textOf(instr, '공통'), pc: textOf(instr, 'PC'), common: textOf(instr, '공통 묶음'), commonPc: textOf(instr, '공통 PC') })};

/** 내장 AI 규칙 */
export const internalAiRules = ${j(textOf(internal, '규칙'))};
`;
}
