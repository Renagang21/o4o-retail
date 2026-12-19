import { useState } from 'react';
import { api } from '../api';
import { StoreMessageEntries, StoreMessageKind, storeMessageKindLabel, threadText, type StoreMessageThread } from '../parts/storeMessages';
import { Badge, DataTable, ErrorNote, Field, ListWorkspace, Section, formatDate, listState, noticeDialog, promptDialog, useAction, useLoad, usePage } from '../ui';

interface MyThread extends StoreMessageThread {
  store: { name: string; slug: string | null };
  storeReplied: boolean;
}

/**
 * My Home 내 문의: 매장에 보낸 문의·상품 구비 요청·방문 구매 예약과 매장 답변.
 * 새 문의는 매장 공개 홈페이지의 '문의'(이 화면 ?store=<slug>&product=<상품>)나 AI 대화에서 보낸다.
 * 같은 문의에 이어 쓸 수 있다(닫힌 문의도 다시 열린다).
 */
export function MyStoreMessages() {
  const list = useLoad(() => api<{ items: MyThread[] }>('/api/me/store-messages').then((r) => r.items), []);
  const [compose, setCompose] = useState(() => {
    const q = new URLSearchParams(window.location.search);
    const store = q.get('store');
    return store && /^[a-z0-9-]{3,40}$/.test(store) ? { store, product: (q.get('product') ?? '').slice(0, 100) } : null;
  });
  const closeCompose = () => {
    setCompose(null);
    window.history.replaceState(null, '', window.location.pathname);
  };
  const action = useAction();
  const page = usePage(list.data, []);
  return (
    <ListWorkspace
      title="내 문의"
      {...listState(list)}
      isEmpty={!list.data?.length}
      emptyMessage="매장에 보낸 문의가 없습니다. '매장 찾기'로 매장을 찾거나 매장 홈페이지의 '문의'나 AI 대화에서 매장에 문의하거나 상품을 들여 달라고 요청할 수 있습니다."
      actions={
        <>
          <a className="btn btn-sm btn-primary" href="/find">
            매장 찾기
          </a>
          <button className="btn btn-sm" onClick={() => void list.reload()}>
            새로 보기
          </button>
        </>
      }
      pagination={page.pagination}
    >
      {compose && (
        <NewStoreMessage
          key={compose.store}
          slug={compose.store}
          product={compose.product}
          onClose={closeCompose}
          onSent={async () => {
            closeCompose();
            await list.reload();
            await noticeDialog('문의를 보냈습니다. 매장 답변이 오면 알림과 메일로 알려 드립니다.');
          }}
        />
      )}
      <p className="muted small">방문 구매 예약은 주문이 아니며, 결제는 매장에 가서 합니다. 매장 답변이 오면 알림과 메일로 알려 드립니다. 전화번호·계좌번호 같은 숫자는 적을 수 없고, 매장에는 이름·연락처가 보이지 않습니다.</p>
      <ErrorNote error={action.error} />
      <DataTable
        caption="내 문의"
        rows={page.rows}
        rowKey={(r) => r.id}
        columns={[
          { key: 'store', header: '매장', cell: (r) => r.store.name },
          { key: 'kind', header: '종류', cell: (r) => <StoreMessageKind t={r} /> },
          { key: 'entries', header: '주고받은 글', cell: (r) => <StoreMessageEntries t={r} viewer="customer" /> },
          {
            key: 'status',
            header: '상태',
            cell: (r) => (r.status === 'closed' ? <Badge>처리 완료</Badge> : r.storeReplied ? <Badge tone="ok">답변 도착</Badge> : <Badge tone="warn">답변 기다림</Badge>),
          },
          { key: 'lastAt', header: '마지막 글', sort: (r) => r.lastAt, cell: (r) => formatDate(r.lastAt) },
        ]}
        menu={(r) => ({
          name: `${r.store.name} 문의`,
          actions: [
            {
              label: '예약 취소',
              danger: true,
              hidden: r.reservation !== 'requested' && r.reservation !== 'confirmed',
              onClick: () =>
                action.run(async () => {
                  const reason = await promptDialog(`${r.store.name} 방문 구매 예약을 취소합니다. 매장에 알립니다.`, { label: '취소 사유(선택)', required: false, maxLength: 1000, multiline: true, confirmLabel: '예약 취소', danger: true });
                  if (reason === null) return;
                  await api('/api/me/store-messages', { method: 'POST', body: { threadId: r.id, cancelReservation: true, ...(reason ? { body: reason } : {}) } });
                  await list.reload();
                }),
            },
          ],
          inline: {
            label: '이어 쓰기',
            onClick: () =>
              action.run(async () => {
                const body = await promptDialog(threadText(r, 'customer'), { label: '보낼 글', required: true, minLength: 1, maxLength: 1000, multiline: true, confirmLabel: '보내기' });
                if (!body) return;
                await api('/api/me/store-messages', { method: 'POST', body: { threadId: r.id, body } });
                await list.reload();
              }),
          },
        })}
      />
    </ListWorkspace>
  );
}

type NewKind = keyof typeof storeMessageKindLabel;
const kstToday = () => new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
const kstDaysLater = (n: number) => new Date(Date.now() + 9 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);

/** 새 문의 작성(매장 홈페이지에서 온 경우). 기존 문의 API 를 그대로 쓴다 */
function NewStoreMessage({ slug, product, onSent, onClose }: { slug: string; product: string; onSent: () => Promise<void>; onClose: () => void }) {
  const store = useLoad(() => api<{ slug: string; name: string }>(`/api/me/store-messages/store?slug=${encodeURIComponent(slug)}`), [slug]);
  const [kind, setKind] = useState<NewKind>('question');
  const [productName, setProductName] = useState(product);
  const [quantity, setQuantity] = useState('1');
  const [visitDate, setVisitDate] = useState('');
  const [body, setBody] = useState('');
  const send = useAction();
  const name = productName.trim();
  const submit = () =>
    send.run(async () => {
      const text = body.trim();
      const payload =
        kind === 'visit_purchase'
          ? { storeSlug: slug, kind, items: [{ name, quantity: Number(quantity) }], visitDate, ...(text ? { body: text } : {}) }
          : kind === 'stock_request'
            ? { storeSlug: slug, kind, productName: name, body: text || `${name} 상품을 들여 주실 수 있을까요?` }
            : { storeSlug: slug, kind, body: name && !text.includes(name) ? `[${name}] ${text}` : text };
      await api('/api/me/store-messages', { method: 'POST', body: payload });
      await onSent();
    });
  return (
    <Section title={store.data ? `${store.data.name}에 문의하기` : '매장에 문의하기'}>
      <ErrorNote error={store.error} />
      {store.data && (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <Field label="종류" required>
            <select value={kind} onChange={(e) => setKind(e.target.value as NewKind)}>
              {(Object.keys(storeMessageKindLabel) as NewKind[]).map((k) => (
                <option key={k} value={k}>
                  {storeMessageKindLabel[k]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="상품" required={kind !== 'question'} hint={kind === 'question' ? '재고를 묻는 상품이 있으면 적어 주세요.' : undefined}>
            <input value={productName} maxLength={100} onChange={(e) => setProductName(e.target.value)} />
          </Field>
          {kind === 'visit_purchase' && (
            <>
              <Field label="수량" required>
                <input type="number" min={1} max={999} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
              </Field>
              <Field label="방문 예정일" required hint="오늘부터 30일 안. 결제는 매장에 가서 합니다.">
                <input type="date" min={kstToday()} max={kstDaysLater(30)} value={visitDate} onChange={(e) => setVisitDate(e.target.value)} />
              </Field>
            </>
          )}
          <Field label="보낼 글" required={kind === 'question'} hint="전화번호·계좌번호 같은 숫자는 적을 수 없습니다. 답변은 이 화면과 알림으로 받습니다.">
            <textarea rows={3} maxLength={1000} value={body} onChange={(e) => setBody(e.target.value)} />
          </Field>
          <ErrorNote error={send.error} />
          <div className="actions-left">
            <button type="submit" className="btn btn-primary" disabled={send.busy}>
              보내기
            </button>
            <button type="button" className="btn" onClick={onClose}>
              닫기
            </button>
          </div>
        </form>
      )}
    </Section>
  );
}
