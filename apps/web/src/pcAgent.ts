/*
 * 이 PC 연결 프로그램 찾기·자동 연결(약국 O4O local-agent 의 한 번 연결 방식 계승, 단순화).
 *
 * 같은 PC 의 연결 프로그램이 127.0.0.1:47831 에 작은 창구를 연다(apps/pc-agent/local.mjs).
 * 화면은 거기서 일회용 값(nonce)을 받고, 로그인한 사업체로 일회용 연결 코드를 새로 받아 건넨다.
 * 연결 코드 외에는 아무것도 건너가지 않는다(credentials: 'omit' — 이 서비스 쿠키를 싣지 않음).
 *
 * https 화면이 127.0.0.1 을 부르면 Chrome 이 '로컬 네트워크 접근' 허용을 묻는다.
 * 막혀 있으면 fetch 가 프로그램이 꺼져 있을 때와 같은 모양으로 실패하므로 권한 상태를 읽어 구분한다(요청하지 않음).
 */
import { api } from './api';
import { serviceOrigin } from './site';

export const LOCAL_AGENT = 'http://127.0.0.1:47831';
const PROBE_TIMEOUT_MS = 3000;

export interface LocalAgentHealth {
  agentVersion: string;
  connected: boolean;
  deviceId: string | null;
  nonce: string;
}
/** found: 프로그램이 응답함 · blocked: 브라우저가 이 PC 접근을 막음 · missing: 아직 없음(설치 전·꺼짐) */
export type Probe = { state: 'found'; health: LocalAgentHealth } | { state: 'blocked' } | { state: 'missing' };

async function localNetworkDenied() {
  try {
    const s = await navigator.permissions.query({ name: 'local-network-access' } as unknown as PermissionDescriptor);
    return s.state === 'denied';
  } catch {
    return false;
  }
}

export async function probeLocalAgent(): Promise<Probe> {
  try {
    const res = await fetch(`${LOCAL_AGENT}/health`, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    const body = (await res.json()) as Partial<LocalAgentHealth> & { ok?: boolean };
    if (res.ok && body.ok && typeof body.nonce === 'string') return { state: 'found', health: body as LocalAgentHealth };
    return { state: 'missing' };
  } catch {
    return (await localNetworkDenied()) ? { state: 'blocked' } : { state: 'missing' };
  }
}

/** 연결 프로그램에 새 연결 코드를 건네 이 사업체로 연결한다. 실패하면 이유 문장을 던진다 */
export async function pairLocalAgent(orgId: string, nonce: string) {
  const { code } = await api<{ code: string }>('/api/org/pc/pairing-codes', { method: 'POST', org: orgId });
  const res = await fetch(`${LOCAL_AGENT}/pair`, {
    method: 'POST',
    credentials: 'omit',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ nonce, server: serviceOrigin(), code }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string };
  if (!res.ok || !body.ok) throw new Error(body.message || 'PC 연결 프로그램이 연결하지 못했습니다. 아래 연결 코드로 직접 연결하세요.');
}
