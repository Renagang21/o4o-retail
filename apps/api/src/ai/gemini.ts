import { z } from 'zod';
import { AppError } from '../http/errors.js';

/*
 * Google AI (Gemini API) 호출. REST 를 직접 부른다 (약국 O4O 와 같은 방식).
 * 키는 환경변수 GEMINI_API_KEY 로만 받고 헤더(x-goog-api-key)로 보낸다. 주소·기록·로그에 남기지 않는다.
 * 대화 내용은 저장하지 않고, 사용량(토큰)만 기록한다.
 */

export type FetchLike = typeof fetch;

export interface GeminiPart {
  text?: string;
  functionCall?: { name: string; args?: Record<string, unknown> };
  functionResponse?: { name: string; response: Record<string, unknown> };
  thoughtSignature?: string;
  [k: string]: unknown;
}
export interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}
export interface GeminiResult {
  content: GeminiContent;
  usage: { inputTokens: number; outputTokens: number };
  finishReason?: string;
}

const KEEP = new Set(['type', 'description', 'properties', 'required', 'items', 'enum', 'minimum', 'maximum', 'minItems', 'maxItems', 'nullable']);

/** zod → Gemini 함수 선언용 스키마 (OpenAPI 부분집합) */
export function toGeminiSchema(schema: z.ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema, { unrepresentable: 'any' }) as Record<string, unknown>;
  const clean = (node: unknown): unknown => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return node;
    const n = node as Record<string, unknown>;
    // 합집합은 첫 형태만 남긴다
    if (Array.isArray(n.anyOf)) return clean({ ...(n.anyOf[0] as object), description: n.description });
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(n)) {
      if (!KEEP.has(k)) continue;
      if (k === 'type' && Array.isArray(v)) out.type = v.find((t) => t !== 'null') ?? 'string';
      else if (k === 'properties') out.properties = Object.fromEntries(Object.entries(v as object).map(([p, s]) => [p, clean(s)]));
      else if (k === 'items') out.items = clean(v);
      else if (k === 'maximum' && typeof v === 'number' && v > 1e12) continue;
      else out[k] = v;
    }
    if (!out.type) out.type = out.properties ? 'object' : 'string';
    return out;
  };
  return clean(json) as Record<string, unknown>;
}

export interface GeminiClient {
  generate(req: {
    model: string;
    system: string;
    contents: GeminiContent[];
    tools: { name: string; description: string; parameters: Record<string, unknown> }[];
  }): Promise<GeminiResult>;
}

export function createGeminiClient(apiKey: string, fetchImpl: FetchLike = fetch): GeminiClient {
  return {
    async generate({ model, system, contents, tools }) {
      if (!/^[a-z0-9.-]{3,60}$/.test(model)) throw new AppError(500, 'AI_MODEL_INVALID', 'AI 모델 이름이 올바르지 않습니다.', '운영자가 AI 설정에서 모델을 확인해야 합니다.');
      let res: Response;
      try {
        res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents,
            ...(tools.length ? { tools: [{ functionDeclarations: tools }], toolConfig: { functionCallingConfig: { mode: 'AUTO' } } } : {}),
            generationConfig: { temperature: 0.2, maxOutputTokens: 2048 },
          }),
          signal: AbortSignal.timeout(45_000),
        });
      } catch {
        throw new AppError(502, 'AI_PROVIDER_ERROR', 'AI 서비스에 연결하지 못했습니다.', '잠시 후 다시 시도하세요.');
      }
      const body = (await res.json().catch(() => null)) as {
        candidates?: { content?: GeminiContent; finishReason?: string }[];
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
        error?: { status?: string };
      } | null;
      if (!res.ok || !body) {
        // 응답 본문(요청 내용이 섞일 수 있음)은 그대로 내보내지 않는다
        const status = body?.error?.status ?? String(res.status);
        throw new AppError(502, 'AI_PROVIDER_ERROR', `AI 서비스가 요청을 처리하지 못했습니다 (${status}).`, status === 'RESOURCE_EXHAUSTED' ? '잠시 후 다시 시도하세요.' : '운영자에게 AI 설정 확인을 요청하세요.');
      }
      const cand = body.candidates?.[0];
      return {
        content: { role: 'model', parts: cand?.content?.parts ?? [{ text: '' }] },
        finishReason: cand?.finishReason,
        usage: {
          inputTokens: body.usageMetadata?.promptTokenCount ?? 0,
          outputTokens: (body.usageMetadata?.candidatesTokenCount ?? 0) + (body.usageMetadata?.thoughtsTokenCount ?? 0),
        },
      };
    },
  };
}
