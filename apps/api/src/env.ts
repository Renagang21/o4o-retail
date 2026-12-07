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
});

export type Env = z.infer<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    // 값은 출력하지 않고 이름만 알린다.
    const names = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`환경변수 설정 오류: ${names}. .env.example 을 참고하세요.`);
  }
  return parsed.data;
}
