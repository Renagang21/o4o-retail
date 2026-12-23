import { useEffect, useRef, useState } from 'react';

/**
 * 업무 화면 이동 요청(알림·홈의 처리할 일·다른 화면 → 작업공간).
 * item 은 업무 id, query 는 그 목록의 거르기 조건과 열 기록(?이름.키=값, 예: { 'orders.open': id }).
 * 작업공간이 이전 거르기 조건을 지우고 query 를 주소에 남긴 뒤 목록을 새로 그린다.
 */
export interface WorkTarget {
  item: string;
  query?: Record<string, string>;
}

export const goWork = (t: string | WorkTarget) => window.dispatchEvent(new CustomEvent<string | WorkTarget>('o4o:tab', { detail: t }));

/** 홈의 처리할 일 → 그 건수와 같은 목록 거르기(서버·MCP 응답은 그대로 두고 화면에서만 맞춘다) */
const signalQuery: Record<string, Record<string, string>> = {
  'members.pending': { 'members.status': 'pending_approval' },
  'orders.draft': { 'orders.status': 'draft' },
  'orders.shipped': { 'orders.status': 'shipped' },
  'ledger.draft': { 'ledger.state': 'draft' },
  'messages.open': { 'msg.view': 'open' },
  'consult.open': { 'consult.status': 'open' },
  'supplier.toAccept': { 'sorders.status': 'submitted' },
  'supplier.toShip': { 'sorders.status': 'accepted' },
  'coop.proposals': { 'proposals.status': 'pending' },
};

export const signalTarget = (s: { key: string; tab: string }): WorkTarget => ({ item: s.tab, query: signalQuery[s.key] });

/** 다른 주소(My 화면 등)에서 같은 목록을 여는 링크 뒷부분: '&item=..&orders.status=..' */
export const signalHref = (s: { key: string; tab: string }) => {
  const q = new URLSearchParams({ item: s.tab, ...signalQuery[s.key] });
  return `&${q.toString()}`;
};

/**
 * 알림이 열어 달라고 남긴 기록(?이름.open=id)을 목록을 다 불러온 뒤(ready) 한 번 연다.
 * 연 뒤에는 주소에서 지워 새로 고침해도 다시 열리지 않는다. 열지 못하면(지워짐·다른 매장·상태 변경) 안내 문구를 돌려준다.
 * 연 상세(또는 안내)가 보이게 옮긴다. 화면은 id="{ns}-record" 를 상세·안내 중 보이는 쪽에 붙인다.
 */
export function useOpenRecord(ns: string, ready: boolean, open: (id: string) => Promise<boolean>, what: string) {
  const [id] = useState(() => new URLSearchParams(window.location.search).get(`${ns}.open`));
  const [missing, setMissing] = useState<string | null>(null);
  const [jump, setJump] = useState(0);
  const done = useRef(false);
  useEffect(() => {
    if (!id || !ready || done.current) return;
    done.current = true;
    const q = new URLSearchParams(window.location.search);
    q.delete(`${ns}.open`);
    const s = q.toString();
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${s ? `?${s}` : ''}${window.location.hash}`);
    void open(id).then((ok) => {
      if (!ok) setMissing(`알림의 ${what} 열 수 없습니다. 지워졌거나 이 사업체에서 볼 수 없는 자료입니다. 아래 목록에서 확인해 주세요.`);
      setJump((n) => n + 1);
    });
    // open 은 그리는 때마다 새로 만들어지지만 한 번만 부른다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, ready]);
  useEffect(() => {
    if (jump) document.getElementById(`${ns}-record`)?.scrollIntoView({ block: 'start' });
  }, [jump, ns]);
  return { missing, clear: () => setMissing(null) };
}
