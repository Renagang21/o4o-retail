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
  /**
   * 공개 페이지(/pub/*) 전용 출처, 예: https://pub.o4o-retail.co.kr (ADR-0003).
   * 비우면 앱 출처(WEB_ORIGINS 첫 값)에서 공개 페이지도 낸다(개발·시험).
   */
  PUBLIC_ORIGIN: z.url().optional(),
  /**
   * 모두의 AI용 매장 서비스(카카오 PlayMCP) 대표 출처, 예: https://retailtok.co.kr (ADR-0003 6장).
   * 이 호스트에서는 PlayMCP 연결(/mcp)·소개 첫 화면만 낸다. 비우면 꺼지고 /mcp/play 만 쓴다.
   */
  RETAILTOK_ORIGIN: z.url().optional(),
  /**
   * 공동 매장 찾기의 상대 서비스 대표 출처(o4o-retail ↔ retailtok), 예: https://retailtok.co.kr.
   * 이 서버의 /api/public/find 가 상대의 /api/public/stores 를 한 번 불러 결과를 합친다. 비우면 자기 서비스만 찾는다.
   */
  PEER_SERVICE_ORIGIN: z.url().optional(),
  /**
   * 이 서버가 내는 서비스(대표자 지시 2026-12-15: 저장소·이미지는 하나, Cloud Run 서비스·DB 는 서비스별로 나눈다).
   * o4o-retail = 구독제 SaaS(기본). retailtok = 모두의 AI용 매장 서비스: 구독 제한·구독 메뉴 없음, /mcp 는 PlayMCP 연결.
   */
  APP_SERVICE: z.enum(['o4o-retail', 'retailtok']).default('o4o-retail'),
  /**
   * 요청이 거쳐 오는 신뢰할 프록시 수. 접속자 IP(로그인 시도 제한)에 쓴다.
   * 0 = 프록시 헤더를 믿지 않음(로컬). Cloud Run 직접 1, 부하분산기 경유 2.
   */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  /** 빌드한 웹 앱 폴더. 설정하면 API 서버가 웹 화면도 낸다(운영 컨테이너). 비우면 vite 개발 서버를 쓴다. */
  WEB_DIST_DIR: z.string().min(1).optional(),
  /** DB 연결 수 상한. 작은 Cloud SQL 은 연결 수가 적어 인스턴스 수 × 이 값이 한도를 넘지 않게 둔다. */
  DB_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
  /**
   * 메일 발송(SMTP). 비우면 메일 기능만 꺼진다(초대는 링크 직접 전달).
   * 운영은 Gmail SMTP(smtp.gmail.com:587, STARTTLS, 앱 비밀번호). SMTP_PASS 는 Secret Manager 에만 둔다.
   */
  SMTP_HOST: z.string().min(1).optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  /** true = 처음부터 TLS(465). false = STARTTLS(587) */
  SMTP_SECURE: z.enum(['true', 'false']).default('false'),
  SMTP_USER: z.string().min(1).optional(),
  SMTP_PASS: z.string().min(1).optional(),
  /** 보내는 주소. 비우면 SMTP_USER */
  EMAIL_FROM: z.email().optional(),
  /** 보내는 사람 이름. 비우면 서비스 이름(O4O Retail·retailtok) */
  EMAIL_FROM_NAME: z.string().min(1).max(60).optional(),
  /** 매장 PC 연결 프로그램 최신 배포판(없으면 업데이트 안내를 하지 않는다). 내려받기 주소는 https, sha256 은 64자 16진수 */
  PC_AGENT_LATEST_VERSION: z.string().regex(/^\d+\.\d+\.\d+$/).optional(),
  PC_AGENT_DOWNLOAD_URL: z.url({ protocol: /^https$/ }).optional(),
  PC_AGENT_DOWNLOAD_SHA256: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  /** 배포판 서명(Ed25519, base64). PC 는 자기에게 고정된 공개키로 확인하고, 맞지 않으면 업데이트하지 않는다 */
  PC_AGENT_DOWNLOAD_SIGNATURE: z.string().regex(/^[A-Za-z0-9+/]{86}==$/).optional(),
  /**
   * 카카오 알림톡(준비만, 기본 꺼짐). 발송 대행사 계약·발신 프로필·템플릿 승인·휴대전화 수집 동의가 모두 끝난 뒤 켠다.
   * 지금은 'none' 만 받는다. 대행사 키는 Secret Manager 에만 둔다.
   */
  /**
   * 소셜로그인(Retail 전용 앱·클라이언트). ID 와 비밀키가 둘 다 있을 때만 그 로그인 버튼이 켜진다.
   * 콜백 주소: {BETTER_AUTH_URL}/api/auth/callback/google · /kakao. 비밀키는 Secret Manager 에만 둔다.
   */
  GOOGLE_CLIENT_ID: z.string().min(10).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(10).optional(),
  /** 카카오 REST API 키 */
  KAKAO_CLIENT_ID: z.string().min(10).optional(),
  /** 카카오 Client Secret(카카오 로그인 → 보안에서 발급·사용함) */
  KAKAO_CLIENT_SECRET: z.string().min(10).optional(),
  /** 카카오 연결 해제 웹훅 인증용 대표 어드민 키(Secret Manager retail-kakao-admin-key). 없으면 웹훅 주소를 열지 않는다 */
  KAKAO_ADMIN_KEY: z.string().min(10).optional(),
  /** 카카오 앱 ID(숫자, 공개 값). 있으면 웹훅의 app_id 가 같을 때만 처리한다 */
  KAKAO_APP_ID: z.string().regex(/^\d{1,20}$/).optional(),
  /**
   * 운영자 카카오톡 알림(Kakao PlayMCP '나에게 보내기'). Retail 전용 PlayMCP 클라이언트로 등록한 값만 쓴다(약국 값 공유 금지).
   * 셋 다(+ BILLING_ENCRYPTION_KEY) 있을 때만 켜진다. 없으면 관리자 화면·이메일 알림만 동작한다.
   */
  PLAYMCP_KAKAO_CLIENT_ID: z.string().min(4).optional(),
  /** OpenAI 플러그인 제출의 도메인 확인 토큰(제출 화면에서 받음). /.well-known/openai-apps-challenge 로 그대로 돌려준다 */
  /**
   * 외부 AI 연결 등록에서 받을 콜백 주소(쉼표 구분, 끝이 * 이면 앞부분 일치). 비우면 제한 없이 받고 동의 화면이 경고만 한다.
   * 운영 권장: https://chatgpt.com/connector/oauth/*,https://chatgpt.com/connector_platform_oauth_redirect,https://claude.ai/api/mcp/auth_callback,https://claude.com/api/mcp/auth_callback
   */
  OAUTH_REDIRECT_ALLOWLIST: z.string().max(2000).optional(),
  /**
   * ChatGPT 앱 목록(디렉터리)에 O4O Retail 이 공개된 뒤의 앱 주소(공개 정보, chatgpt.com 아래).
   * 비어 있으면 화면은 '심사·공개 전' 안내를 보인다. 공개되면 이 값만 넣으면 안내가 바뀐다.
   */
  CHATGPT_APP_URL: z.url({ protocol: /^https$/, hostname: /^(chatgpt\.com|chat\.openai\.com)$/ }).optional(),
  PLAYMCP_APP_URL: z.url({ protocol: /^https$/, hostname: /^playmcp\.kakao\.com$/ }).optional(),
  OPENAI_APPS_CHALLENGE: z.string().regex(/^[A-Za-z0-9._~+\/=-]{8,512}$/).optional(),
  PLAYMCP_KAKAO_MEMO_TOOL: z.string().min(1).optional(),
  /**
   * 외부 AI 도구 묶음 전환 스위치. 비우면 지금 운영(ChatGPT 55·일반 62 legacy, PlayMCP 17).
   * unified: ChatGPT·Claude·PlayMCP·그 밖의 연결 모두 공통 20개(공통 17 + PC 3, 대표자 결정 2026-12-19).
   * 운영 전환은 대표자 승인 뒤에만 켠다(docs/operations/MCP-COMMON-20-SWITCH-V1.md).
   */
  MCP_TOOLSET: z.enum(['legacy', 'unified']).optional(),
  /** 운영자 한 사람당 하루 카카오톡 알림 최대 건수(기본 20) */
  OPS_KAKAO_DAILY_LIMIT: z.coerce.number().int().min(1).max(200).default(20),
  /** 요청 제한(DB 공용 계수). 비우면 운영(production)에서만 켠다. 시험에서 확인할 때 on */
  RATE_LIMITS: z.enum(['on', 'off']).optional(),
  /** 요청 제한 한도 바꾸기(운영 설정): "mcp-connection=200,oauth-register=500/3600" — 이름=최대[/창 초] */
  RATE_LIMIT_OVERRIDES: z.string().max(1000).optional(),
  ALIMTALK_PROVIDER: z.enum(['none']).default('none'),
  /**
   * 서비스별 주소 공간(admin.·store.·supplier.·coop.·community.·launch.(상품 런칭)·campaign.).
   * true 면 대표 주소(WEB_ORIGINS 첫 값) 아래 서브도메인으로 화면을 나누고, 관리자는 admin. 에서 Google 로만 로그인한다.
   * DNS·인증서가 준비된 뒤 켠다. 문제가 생기면 false 로 되돌리면 한 주소 체계로 돌아간다.
   */
  SPACES_ENABLED: z.enum(['true', 'false', 'admin']).default('false'),
  /**
   * 공용 체험(Demo) 매장의 기본 시연 자료 기준 시각(ISO). 이 시각까지 만든 Demo 매장(organizations.demo) 자료는 고치거나 지울 수 없고,
   * 뒤에 만든 자료만 정리 대상이다(demo-data.ts). 비우면 꺼짐(기본). 실제 전환은 대표자 결정 뒤
   */
  DEMO_BASE_UNTIL: z.iso.datetime({ offset: true }).optional(),
  /**
   * 이 서비스가 열지 않는 업무 공간(쉼표나 공백 구분, 예: funding,campaign — 배포 명령에서는 공백). 하위 주소를 만들지 않고 화면 링크·메뉴도 내지 않는다.
   * 상품 런칭·캠페인을 약국 공동 공간으로 보내는 서비스용(retailtok). 상품 런칭(funding)·캠페인(campaign)만 끌 수 있다.
   */
  SPACES_OFF: z
    .string()
    .optional()
    .transform((v) => (v ?? '').split(/[\s,]+/).filter(Boolean))
    .pipe(z.array(z.enum(['funding', 'campaign']))),
  /**
   * 매장 구독 상태에 따른 업무 제한(미구독·만료 시 조회·내보내기·재구독 등만 허용).
   * 비우면 결제(토스)가 설정된 경우에만 켠다. 결제를 받을 수 없을 때 매장 업무가 막히지 않게 하기 위함이다.
   */
  SUBSCRIPTION_ENFORCEMENT: z.enum(['on', 'off']).optional(),
  /** 공용 체험(Demo) 계정·매장 보호(demo.ts). 기본 꺼짐. 켜도 운영자가 지정한 계정·매장에만 적용한다 */
  DEMO_PROTECT: z.enum(['on', 'off']).default('off'),
  /** Demo 계정 앞으로 가는 메일 가운데 보내도 되는 지정 운영자 주소(쉼표로 구분). 비우면 Demo 계정에는 메일을 보내지 않는다 */
  DEMO_MAIL_ALLOW: z
    .string()
    .optional()
    .transform((v) => (v ?? '').split(/[\s,]+/).filter(Boolean)),
  /**
   * 로그인 화면 '공용 체험 계정으로 들어가기' 단추에 쓸 공개 체험 계정(o4o-management #45 8057240074). 둘 다 있어야 하고 기본 없음.
   * 비밀번호는 Secret Manager 에만 둔다. 보호가 켜져 있고 그 계정이 지정된 Demo 계정이며 비밀번호가 실제와 맞을 때만 공개한다(demo.ts publicDemoLogin)
   */
  DEMO_LOGIN_EMAIL: z.email().optional(),
  DEMO_LOGIN_PASSWORD: z.string().min(1).optional(),
});

export type Env = z.infer<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  // 빈 값(예: TOSS_SECRET_KEY=)은 설정하지 않은 것으로 본다.
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v !== ''));
  const parsed = schema.safeParse(cleaned);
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
  const d = parsed.data;
  if (d.SMTP_HOST && (!d.SMTP_USER || !d.SMTP_PASS)) {
    throw new Error('환경변수 설정 오류: SMTP_HOST 를 쓰려면 SMTP_USER·SMTP_PASS 가 필요합니다.');
  }
  for (const p of ['GOOGLE', 'KAKAO'] as const) {
    if (!!d[`${p}_CLIENT_ID`] !== !!d[`${p}_CLIENT_SECRET`]) {
      throw new Error(`환경변수 설정 오류: ${p}_CLIENT_ID 와 ${p}_CLIENT_SECRET 은 함께 설정합니다.`);
    }
  }
  if (d.PUBLIC_ORIGIN && new URL(d.PUBLIC_ORIGIN).origin !== d.PUBLIC_ORIGIN.replace(/\/$/, '')) {
    throw new Error('환경변수 설정 오류: PUBLIC_ORIGIN 은 경로 없는 출처(https://호스트)로 적습니다.');
  }
  if (d.PEER_SERVICE_ORIGIN && new URL(d.PEER_SERVICE_ORIGIN).origin !== d.PEER_SERVICE_ORIGIN.replace(/\/$/, '')) {
    throw new Error('환경변수 설정 오류: PEER_SERVICE_ORIGIN 은 경로 없는 출처(https://호스트)로 적습니다.');
  }
  if (d.RETAILTOK_ORIGIN && new URL(d.RETAILTOK_ORIGIN).origin !== d.RETAILTOK_ORIGIN.replace(/\/$/, '')) {
    throw new Error('환경변수 설정 오류: RETAILTOK_ORIGIN 은 경로 없는 출처(https://호스트)로 적습니다.');
  }
  if (d.APP_SERVICE === 'retailtok') {
    if (d.SUBSCRIPTION_ENFORCEMENT === 'on') throw new Error('환경변수 설정 오류: retailtok 서비스에는 구독 제한(SUBSCRIPTION_ENFORCEMENT=on)이 없습니다.');
    // retailtok 서비스는 자기 대표 주소(WEB_ORIGINS)에서 바로 /mcp 를 낸다. 호스트 나누기(RETAILTOK_ORIGIN)는 o4o-retail 서비스 전용
    if (d.RETAILTOK_ORIGIN) throw new Error('환경변수 설정 오류: RETAILTOK_ORIGIN 은 o4o-retail 서비스에서만 씁니다.');
  }
  if (d.NODE_ENV === 'production') {
    const insecure = [d.BETTER_AUTH_URL, ...d.WEB_ORIGINS.split(','), d.PUBLIC_ORIGIN ?? 'https://x', d.RETAILTOK_ORIGIN ?? 'https://x', d.PEER_SERVICE_ORIGIN ?? 'https://x'].some((u) => !u.trim().startsWith('https://'));
    if (insecure) throw new Error('환경변수 설정 오류: 운영(production)에서는 BETTER_AUTH_URL·WEB_ORIGINS·PUBLIC_ORIGIN·RETAILTOK_ORIGIN·PEER_SERVICE_ORIGIN 을 https 로 둡니다.');
  }
  if (d.SPACES_ENABLED !== 'false' && !(d.GOOGLE_CLIENT_ID && d.GOOGLE_CLIENT_SECRET)) {
    throw new Error('환경변수 설정 오류: SPACES_ENABLED 를 켜려면 관리자 Google 로그인(GOOGLE_CLIENT_ID·GOOGLE_CLIENT_SECRET)이 필요합니다.');
  }
  return d;
}

/** 공개 페이지 주소의 출처. PUBLIC_ORIGIN 이 없으면 앱 출처를 쓴다. */
export const publicOrigin = (env: Env) => (env.PUBLIC_ORIGIN ?? env.WEB_ORIGINS.split(',')[0]!.trim()).replace(/\/$/, '');

/** 대표 웹 주소(WEB_ORIGINS 의 첫 값). 메일 링크·로그인 화면 주소에 쓴다 */
/** 요청 제한을 켤지(앱 계수기와 Better Auth 로그인·가입 제한이 같은 판단을 쓴다). 비우면 운영(production)에서만 켠다 */
export const rateLimitsOn = (env: Env) => (env.RATE_LIMITS ?? (env.NODE_ENV === 'production' ? 'on' : 'off')) === 'on';
export const webOrigin = (env: Env) => env.WEB_ORIGINS.split(',')[0]!.trim();
