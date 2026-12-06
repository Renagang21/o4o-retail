/**
 * ChatGPT 화장품 플러그인 — 연결 동의 · 연결 관리(STAGE-6 결정 2 · 3).
 * 화장품은 o4o-약국과 플러그인 · 주소를 따로 둔다: MCP `https://api.cosmecare.co.kr/api/kcos-ai/mcp`.
 * ChatGPT 가 로그인을 넘기면 대표 진입 `/chatgpt/connect?request=<id>` 가 열린다.
 * 아래 경로는 o4o-약국에 요청한 **제안 형태**다(STAGE-6 「o4o-약국 요청」, 지금 공개 앱 `/api/external-ai/*` 와 같은 꼴).
 * 서버가 아직 없으면 404 → 「준비 중」 안내.
 */
import { api } from '@o4o-retail/web-shared/api';
import { siteHost } from '@o4o-retail/web-shared/site';

const BASE = '/api/kcos-ai';

/** ChatGPT 「앱 · 커넥터」에 넣는 주소. */
export const CHATGPT_MCP_URL = `https://${siteHost('api')}${BASE}/mcp`;

export interface ConsentInfo {
  clientName: string;
  existingConnections: number;
  /** 그 사람의 화장품 역할(안내용) — 판정은 도구를 부를 때마다 서버가 한다. */
  roles: string[];
}

export interface ChatgptConnection {
  id: string;
  clientName: string;
  createdAt: string;
  expiresAt: string;
}

function dataOf<T>(body: unknown): T {
  return (body as { data?: T } | undefined)?.data as T;
}

/** 돌아갈 곳은 https 주소만(ChatGPT 리디렉트). */
export function safeRedirect(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  try {
    return new URL(url).protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

export async function getConsent(request: string): Promise<ConsentInfo> {
  const { data } = await api.get(`${BASE}/consent`, { params: { request } });
  const body = dataOf<Partial<ConsentInfo>>(data) ?? {};
  return {
    clientName: body.clientName || 'ChatGPT',
    existingConnections: body.existingConnections ?? 0,
    roles: Array.isArray(body.roles) ? body.roles : [],
  };
}

export async function approveConsent(request: string, replaceExisting: boolean): Promise<string> {
  const { data } = await api.post(`${BASE}/consent`, { request, replaceExisting });
  const url = safeRedirect(dataOf<{ redirectUrl?: string }>(data)?.redirectUrl);
  if (!url) throw new Error('돌아갈 주소가 올바르지 않습니다.');
  return url;
}

export async function denyConsent(request: string): Promise<string> {
  const { data } = await api.post(`${BASE}/consent/deny`, { request });
  const url = safeRedirect(dataOf<{ redirectUrl?: string }>(data)?.redirectUrl);
  if (!url) throw new Error('돌아갈 주소가 올바르지 않습니다.');
  return url;
}

export async function listConnections(): Promise<ChatgptConnection[]> {
  const { data } = await api.get(`${BASE}/connections`);
  return dataOf<ChatgptConnection[]>(data) ?? [];
}

export async function revokeConnection(id: string): Promise<void> {
  await api.delete(`${BASE}/connections/${encodeURIComponent(id)}`);
}

export const ROLE_LABEL: Readonly<Record<string, string>> = {
  store_owner: '매장 경영자',
  supplier: '공급자',
  operator: '운영자',
  admin: '화장품 Admin',
};

/** ChatGPT 에서 역할별로 할 수 있는 일(이용 안내 · 동의 화면). */
export const CHATGPT_ABILITIES: { role: string; items: string[] }[] = [
  {
    role: '매장 경영자',
    items: [
      '공급 상품 찾기',
      '상품 화장품 정보 · 매장용 설명 요약',
      'POP 문구 만들기',
      '주문 현황 보기',
    ],
  },
  { role: '공급자', items: ['받은 주문 · 처리 상태', '내 상품 공급 승인 상태', '매장 자료 상태'] },
  { role: '운영자', items: ['가입 · 공급 승인 대기', '주문 현황(보기만)'] },
];

export const CHATGPT_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  NOT_FOUND: 'ChatGPT 화장품 연결은 준비 중입니다.',
  KCOS_MCP_NOT_CONFIGURED: 'ChatGPT 화장품 연결은 준비 중입니다.',
  INVALID_REQUEST: '연결 요청이 만료됐거나 올바르지 않습니다. ChatGPT 에서 다시 연결해 주세요.',
  REQUEST_EXPIRED: '연결 요청이 만료됐습니다. ChatGPT 에서 다시 연결해 주세요.',
  AUTH_REQUIRED: '다시 로그인해 주세요.',
};
