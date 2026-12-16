/**
 * 공통 묶음 결과 글(TextContent)을 사람이 읽기 쉬운 마크다운으로(카카오 개발가이드: API 응답을 그대로 쓰지 말고
 * 정제된 텍스트 권장). 같은 값은 구조화 결과(structuredContent, JSON)로 그대로 함께 보낸다.
 * 규칙은 단순하다: 칸 이름: 값 목록, 목록은 한 줄에 한 항목, 제목·이름과 주소가 있으면 링크로.
 */
const MAX_DEPTH = 3;

const scalar = (v: unknown): string => {
  if (v === null || v === undefined) return '-';
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'string') return v.replace(/\s*\n\s*/g, ' ');
  return String(v);
};

const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date);

/** 한 줄 요약: 링크(title/name + url) 먼저, 나머지는 '칸: 값' */
function inline(v: unknown, depth: number): string {
  if (Array.isArray(v)) return v.length ? `[${v.map((x) => inline(x, depth + 1)).join('; ')}]` : '없음';
  if (!isPlain(v)) return scalar(v);
  if (depth > MAX_DEPTH) return '…';
  const label = typeof v.title === 'string' ? v.title : typeof v.name === 'string' ? v.name : null;
  const url = typeof v.url === 'string' ? v.url : null;
  const head = label && url ? `[${label}](${url})` : label;
  const rest = Object.entries(v)
    .filter(([k, x]) => x !== undefined && !(head && (k === 'title' || k === 'name' || (url && k === 'url'))))
    .map(([k, x]) => `${k}: ${inline(x, depth + 1)}`);
  return [head, ...rest].filter(Boolean).join(' · ');
}

function block(key: string, v: unknown): string[] {
  if (Array.isArray(v)) {
    if (!v.length) return [`**${key}**: 없음`];
    return [`**${key}** (${v.length})`, ...v.map((x) => `- ${inline(x, 1)}`)];
  }
  if (isPlain(v) && Object.keys(v).length > 3) return [`**${key}**`, ...Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => `- ${k}: ${inline(x, 2)}`)];
  return [`**${key}**: ${inline(v, 1)}`];
}

export function toMarkdown(value: unknown): string {
  if (isPlain(value) && isPlain(value.error)) {
    const e = value.error;
    return [`**오류** ${scalar(e.code)}: ${scalar(e.message)}`, e.nextAction ? `다음: ${scalar(e.nextAction)}` : ''].filter(Boolean).join('\n\n');
  }
  if (Array.isArray(value)) return block('items', value).join('\n');
  if (!isPlain(value)) return scalar(value);
  const sections: string[] = [];
  for (const [k, v] of Object.entries(value)) {
    if (v === undefined) continue;
    sections.push(block(k, v).join('\n'));
  }
  return sections.join('\n\n') || '결과가 없습니다.';
}
