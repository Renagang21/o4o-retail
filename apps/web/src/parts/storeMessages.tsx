import { Badge } from '../ui';

/** 고객 문의 대화방(매장 화면·My Home 내 문의가 함께 쓴다). API: /api/org/store-messages · /api/me/store-messages */
export interface StoreMessageEntry {
  author: 'customer' | 'store';
  body: string;
  createdAt: string;
}
export interface StoreMessageThread {
  id: string;
  kind: 'question' | 'stock_request';
  productName: string | null;
  body: string;
  status: 'open' | 'closed';
  createdAt: string;
  lastAt: string;
  entries: StoreMessageEntry[];
}

export const storeMessageKindLabel = { question: '문의', stock_request: '상품 구비 요청' } as const;

export function StoreMessageKind({ t }: { t: StoreMessageThread }) {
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
