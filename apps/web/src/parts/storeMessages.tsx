import { Badge } from '../ui';

/** 고객 문의 대화방(매장 화면·My Home 내 문의가 함께 쓴다). API: /api/org/store-messages · /api/me/store-messages */
export interface StoreMessageEntry {
  author: 'customer' | 'store';
  body: string;
  createdAt: string;
}
export type Reservation = 'requested' | 'confirmed' | 'completed' | 'cancelled';
export interface StoreMessageThread {
  id: string;
  kind: 'question' | 'stock_request' | 'visit_purchase';
  productName: string | null;
  /** 방문 구매 예약(주문·결제 아님, 결제는 매장 방문 때) */
  items: { name: string; quantity: number }[] | null;
  visitDate: string | null;
  reservation: Reservation | null;
  body: string;
  status: 'open' | 'closed';
  createdAt: string;
  lastAt: string;
  entries: StoreMessageEntry[];
}

export const storeMessageKindLabel = { question: '문의', stock_request: '상품 구비 요청', visit_purchase: '방문 구매 예약' } as const;
export const reservationLabel: Record<Reservation, string> = { requested: '예약 접수', confirmed: '매장 확인', completed: '방문 구매 완료', cancelled: '예약 취소' };
const reservationTone: Record<Reservation, 'neutral' | 'ok' | 'warn' | 'bad'> = { requested: 'warn', confirmed: 'ok', completed: 'neutral', cancelled: 'bad' };
/** '2026-12-20' → '12월 20일' */
export const visitDay = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;

export function StoreMessageKind({ t }: { t: StoreMessageThread }) {
  if (t.kind === 'visit_purchase' && t.items && t.visitDate && t.reservation)
    return (
      <span className="stack-sm">
        <span>
          <Badge tone="ok">방문 예약</Badge> <Badge tone={reservationTone[t.reservation]}>{reservationLabel[t.reservation]}</Badge>
        </span>
        <span className="small">{visitDay(t.visitDate)} 방문</span>
        <span className="small">{t.items.map((i) => `${i.name} ${i.quantity}개`).join(', ')}</span>
      </span>
    );
  return t.kind === 'stock_request' ? (
    <span>
      <Badge tone="ok">구비 요청</Badge> <span className="small">{t.productName}</span>
    </span>
  ) : (
    <Badge>문의</Badge>
  );
}

/** 주고받은 글(최근 20개). viewer 쪽 글은 '나', 상대는 '고객'·'매장' */
export function StoreMessageEntries({ t, viewer }: { t: StoreMessageThread; viewer: 'customer' | 'store' }) {
  const who = (a: StoreMessageEntry['author']) => (a === viewer ? '나' : a === 'customer' ? '고객' : '매장');
  return (
    <ul className="notice-list msg-thread">
      {t.entries.map((e, i) => (
        <li key={i}>
          <span className="small muted">{who(e.author)}</span>
          <span className="pre">{e.body}</span>
        </li>
      ))}
    </ul>
  );
}

/** 답하기·이어 쓰기 창에 보일 최근 대화(줄바꿈 글) */
export function threadText(t: StoreMessageThread, viewer: 'customer' | 'store', last = 6) {
  const who = (a: StoreMessageEntry['author']) => (a === viewer ? '나' : a === 'customer' ? '고객' : '매장');
  const head = t.kind === 'stock_request' ? `상품 구비 요청: ${t.productName}\n` : '';
  return head + t.entries.slice(-last).map((e) => `${who(e.author)}: ${e.body.length > 120 ? `${e.body.slice(0, 120)}…` : e.body}`).join('\n');
}
