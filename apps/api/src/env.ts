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
  return parsed.data;
}
