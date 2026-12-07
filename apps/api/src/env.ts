import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(3000),
  DATABASE_URL: z.string().min(1),
  /** Better Auth 서명 키. 저장소에 넣지 않는다 (ADR-0002 2.7). */
  BETTER_AUTH_SECRET: z.string().min(32),
  /** API 공개 주소, 예: http://localhost:3000 */
  BETTER_AUTH_URL: z.url(),
  /** 화면 주소(쉼표 구분). CORS·쿠키 허용 대상. */
  WEB_ORIGINS: z.string().default('http://localhost:5173'),
  /** 토스페이먼츠. 없으면 결제 기능은 '설정 안 됨'으로 응답한다. 저장소에 넣지 않는다. */
  TOSS_SECRET_KEY: z.string().min(10).optional(),
  TOSS_CLIENT_KEY: z.string().min(10).optional(),
  /** 빌링키 암호화 키 (openssl rand -hex 32) */
  BILLING_ENCRYPTION_KEY: z.string().regex(/^[0-9a-f]{64}$/i).optional(),
  /**
   * 파일 저장 버킷 (Google Cloud Storage). 둘 다 비우면 파일을 DB 에 둔다(개발용).
   * 인증은 실행 환경의 서비스 계정(ADC)으로 하고 키 값은 두지 않는다.
   */
  /** 내장 업무 AI (Google Gemini API 키). 비우면 내장 AI 만 꺼진다. 저장소에 넣지 않는다. */
  GEMINI_API_KEY: z.string().min(10).optional(),
  /** Google 음성 인식·합성을 쓸 Google Cloud 프로젝트 ID (인증은 ADC). 비우면 브라우저 음성만 쓴다. */
  GOOGLE_CLOUD_PROJECT: z.string().regex(/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/).optional(),
  GCS_PRIVATE_BUCKET: z.string().regex(/^[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]$/).optional(),
  GCS_PUBLIC_BUCKET: z.string().regex(/^[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]$/).optional(),
});

export type Env = z.infer<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    // 값은 출력하지 않고 이름만 알린다.
    const names = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`환경변수 설정 오류: ${names}. .env.example 을 참고하세요.`);
  }
  if (parsed.data.TOSS_SECRET_KEY && !parsed.data.BILLING_ENCRYPTION_KEY) {
    throw new Error('환경변수 설정 오류: TOSS_SECRET_KEY 를 쓰려면 BILLING_ENCRYPTION_KEY 가 필요합니다.');
  }
  if (!!parsed.data.GCS_PRIVATE_BUCKET !== !!parsed.data.GCS_PUBLIC_BUCKET) {
    throw new Error('환경변수 설정 오류: GCS_PRIVATE_BUCKET 과 GCS_PUBLIC_BUCKET 은 함께 설정합니다.');
  }
  if (parsed.data.GCS_PRIVATE_BUCKET && parsed.data.GCS_PRIVATE_BUCKET === parsed.data.GCS_PUBLIC_BUCKET) {
    throw new Error('환경변수 설정 오류: 거래 자료(비공개)와 공개 콘텐츠는 다른 버킷을 씁니다.');
  }
  return parsed.data;
}
