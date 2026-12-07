import { z } from 'zod';

/*
 * 내장 AI (업무 AI). 초기 제공자는 Google AI(Gemini). 콘텐츠·이미지·영상·홈페이지 제작 AI 는 두지 않는다.
 * "모두의 AI" 는 기본 협력 방향이지만 공식 연결 규격을 확인하기 전에는 켤 수 없다(설정 자리만 둔다).
 */

export const aiProviders = ['google'] as const;
export const AI_DEFAULT_MODEL = 'gemini-3.8-flash';
const modelName = z.string().trim().regex(/^[a-z0-9.-]{3,60}$/, '모델 이름은 영문 소문자·숫자·.-');

export const aiSettingsInput = z.object({
  enabled: z.boolean(),
  provider: z.enum(aiProviders),
  model: modelName,
  /** browser: 브라우저 음성 기능, google: Google 음성 인식·합성 */
  voiceMode: z.enum(['browser', 'google']),
  ttsVoice: z.string().trim().max(60).default(''),
  /** 사업체별 월 요청 한도 (0 이면 막음) */
  monthlyRequestsPerOrg: z.number().int().min(0).max(100_000),
  /** 모델별 단가 (1백만 토큰당 USD). 비워 두면 비용을 '단가 미설정'으로 둔다 */
  pricing: z.record(modelName, z.object({ inputUsdPerMTok: z.number().min(0).max(1000), outputUsdPerMTok: z.number().min(0).max(1000) })).default({}),
  usdKrw: z.number().min(500).max(5000).default(1400),
  /** 모두의 AI 병용 자리: 규격 확인 전에는 enabled=false 만 받는다 */
  modu: z.object({ enabled: z.literal(false), note: z.string().trim().max(500).default('') }).default({ enabled: false, note: '' }),
});
export type AiSettings = z.infer<typeof aiSettingsInput>;

export const aiDefaultSettings: AiSettings = {
  enabled: true,
  provider: 'google',
  model: AI_DEFAULT_MODEL,
  voiceMode: 'browser',
  ttsVoice: '',
  monthlyRequestsPerOrg: 1000,
  pricing: {},
  usdKrw: 1400,
  modu: { enabled: false, note: '공식 API·서비스 연결 규격 확인 후 병용 예정' },
};

export const aiChatInput = z.object({
  /** 대화는 서버에 저장하지 않는다. 화면이 최근 8턴까지 보낸다 */
  messages: z
    .array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().trim().min(1).max(4000) }))
    .min(1)
    .max(16)
    .refine((m) => m[m.length - 1]!.role === 'user', '마지막은 사용자 말이어야 합니다'),
});

export const aiActionInput = z.object({
  requestId: z.uuid(),
  tool: z.string().max(60),
  args: z.record(z.string(), z.unknown()),
  /** 사람이 확인 카드를 보고 누른 경우에만 true */
  confirmed: z.literal(true),
});

export interface AiProposal {
  requestId: string;
  tool: string;
  args: Record<string, unknown>;
  summary: string;
}
