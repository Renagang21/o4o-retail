/**
 * 외부 AI(MCP) 응답 정리 층 (WO-O4O-RETAIL-CHATGPT-PRE-SUBMISSION-FIX-V1 R1-1~3).
 * - 업무 함수 결과는 화면과 같다. 외부 AI 로 내보내기 직전에 사람·내부 식별자를 뺀다.
 * - 일을 이어 가는 데 필요한 ID(상품·발주·취급상품·콘텐츠·모집·문의·사업체 등 `id`·`*Id`)는 남긴다.
 * - 빼는 것: 사용자 ID·이메일, 처리자 사용자 ID(`*By`), 파일 해시·크기·내부 판 번호, 중복 대조용 내부 ID,
 *   공개 키, 감사 대상 표지, 연결 클라이언트 ID(경로 `mcp:클라이언트` → '외부 AI').
 *   파일 크기(size)는 해시와 함께 있는 저장 파일 칸에서만 뺀다(PC 파일 목록의 크기는 업무 자료).
 * 도구 파일이 칸을 더해도 이 층이 막으므로, 공통 시험은 모든 도구 결과를 이 기준으로 검사한다.
 */
const DROP_KEYS = new Set([
  'userId',
  'email',
  'actorUserId',
  'sha256',
  'revision',
  'duplicateOfId',
  'publicKey',
  'targetType',
  'targetId',
  'seenAt',
  'ip',
  'userAgent',
]);

/** 처리자 사용자 ID 칸(createdBy·answeredBy·decidedBy …). 값이 글(사용자 ID)일 때만 뺀다 */
const isActorKey = (k: string) => /^[a-z]+By$/.test(k);

export function sanitizeForAi(value: unknown, depth = 0): unknown {
  if (depth > 20) return value;
  if (Array.isArray(value)) return value.map((v) => sanitizeForAi(v, depth + 1));
  if (value instanceof Date) return value;
  if (!value || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  const stored = 'sha256' in (value as object);
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (DROP_KEYS.has(k) || (stored && k === 'size')) continue;
    if (isActorKey(k) && (typeof v === 'string' || v === null)) continue;
    if (k === 'channel' && typeof v === 'string' && v.startsWith('mcp:')) {
      out[k] = '외부 AI';
      continue;
    }
    out[k] = sanitizeForAi(v, depth + 1);
  }
  return out;
}

/** 시험·점검용: 결과 안에 남은 사람·내부 식별자 칸의 경로 */
export function findSensitiveKeys(value: unknown, path = '$'): string[] {
  if (Array.isArray(value)) return value.flatMap((v, i) => findSensitiveKeys(v, `${path}[${i}]`));
  if (!value || typeof value !== 'object' || value instanceof Date) return [];
  return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => [
    ...(DROP_KEYS.has(k) || (isActorKey(k) && typeof v === 'string') || (k === 'channel' && typeof v === 'string' && v.startsWith('mcp:'))
      ? [`${path}.${k}`]
      : []),
    ...findSensitiveKeys(v, `${path}.${k}`),
  ]);
}
