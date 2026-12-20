import { api, type MembershipView } from '../api';
import { StoreMessageEntries, StoreMessageKind, threadText, type StoreMessageThread } from '../parts/storeMessages';
import { Badge, DataTable, ErrorNote, ListWorkspace, formatDate, listState, promptDialog, useAction, useListQuery, useLoad, usePage } from '../ui';

interface StoreThread extends StoreMessageThread {
  awaitingReply: boolean;
}

const VIEWS = [
  { key: 'open', label: '답할 차례' },
  { key: 'all', label: '전체' },
] as const;
const KINDS = [
  { key: '', label: '모든 종류' },
  { key: 'question', label: '문의' },
  { key: 'stock_request', label: '상품 구비 요청' },
  { key: 'visit_purchase', label: '방문 구매 예약' },
] as const;

/**
 * 고객 문의: 손님이 AI 대화(모두의 AI)·My Home 에서 보낸 문의와 상품 구비 요청. 한 문의가 대화방 하나다.
 * 손님은 '고객'으로만 보이고, 답변은 손님의 AI 대화·내 알림으로 전달된다. 같은 문의에 여러 번 답하고 '처리 완료'로 닫는다.
 */
export function CustomerMessages({ m }: { m: MembershipView }) {
  const [f, setF] = useListQuery('msg', { view: 'open', kind: '' });
  const list = useLoad(
    () =>
      api<{ items: StoreThread[] }>(`/api/org/store-messages?open=${f.view === 'open' ? '1' : '0'}${f.kind ? `&kind=${f.kind}` : ''}`, { org: m.orgId }).then((r) => r.items),
    [m.orgId, f.view, f.kind],
  );
  const action = useAction();
  const page = usePage(list.data, [m.orgId, f.view, f.kind]);
  const reply = (r: StoreThread) =>
    action.run(async () => {
      const text = await promptDialog(threadText(r, 'store'), { label: '답변', required: true, minLength: 1, maxLength: 1000, multiline: true, confirmLabel: '보내기' });
      if (!text) return;
      await api(`/api/org/store-messages/${r.id}/reply`, { method: 'POST', org: m.orgId, body: { reply: text } });
      await list.reload();
    });
  /** 방문 구매 예약: 확인·방문 구매 완료·거절(확인·거절은 손님에게 알림, 함께 보낼 말은 선택) */
  const reserve = (r: StoreThread, act: 'confirm' | 'complete' | 'cancel') =>
    action.run(async () => {
      const ask = {
        confirm: '예약을 확인합니다. 손님에게 함께 보낼 말이 있으면 적으세요(비워도 됩니다). 매장 자체 온라인 결제 링크가 있으면 넣을 수 있습니다.',
        complete: '손님이 매장에 와서 사고 결제까지 마쳤으면 방문 구매 완료로 기록합니다.',
        cancel: '이 예약을 받을 수 없다고 손님에게 알립니다. 이유를 적어 주세요(비워도 됩니다).',
      }[act];
      const label = { confirm: '예약 확인', complete: '방문 구매 완료', cancel: '예약 거절' }[act];
      const message = await promptDialog(`${threadText(r, 'store')}\n\n${ask}`, { label: '손님에게 보낼 말', required: false, maxLength: 1000, multiline: true, confirmLabel: label, danger: act === 'cancel' });
      if (message === null) return;
      await api(`/api/org/store-messages/${r.id}/reservation`, { method: 'POST', org: m.orgId, body: { action: act, ...(message ? { message } : {}) } });
      await list.reload();
    });
  return (
    <ListWorkspace
      title="고객 문의"
      {...listState(list)}
      isEmpty={!list.data?.length}
      filterActive={!!f.kind}
      noResultsMessage="선택한 종류에 해당하는 문의가 없습니다."
      emptyMessage={f.view === 'open' ? '답할 문의가 없습니다.' : '받은 문의가 없습니다.'}
      filters={
        <>
          <div className="tabs tabs-sm" role="tablist">
            {VIEWS.map((v) => (
              <button key={v.key} role="tab" aria-selected={f.view === v.key} className={f.view === v.key ? 'is-active' : ''} onClick={() => setF({ view: v.key })}>
                {v.label}
              </button>
            ))}
          </div>
          <select aria-label="종류" value={f.kind} onChange={(e) => setF({ kind: e.target.value })}>
            {KINDS.map((k) => (
              <option key={k.key} value={k.key}>
                {k.label}
              </option>
            ))}
          </select>
        </>
      }
      actions={
        <button className="btn btn-sm" onClick={() => void list.reload()}>
          새로 보기
        </button>
      }
      pagination={page.pagination}
    >
      <p className="muted small">
        손님이 매장 홈페이지·AI 대화에서 보낸 문의·상품 구비 요청입니다. 방문 구매 예약은 새로 받지 않으며, 이미 받은 예약만 여기서 확인·완료·거절합니다(주문·결제가 아니며 서비스는 대금을 받지 않습니다). 답변은 손님의 AI 대화와 내 알림으로 전달되고, 연락처는 받지 않습니다. 같은 문의에 여러 번 답할 수 있으며, 끝난 문의는 ‘처리 완료’로 닫습니다(손님이 다시 쓰면 열립니다).
      </p>
      <ErrorNote error={action.error} />
      <DataTable
        caption="고객 문의"
        rows={page.rows}
        rowKey={(r) => r.id}
        columns={[
          { key: 'kind', header: '종류', cell: (r) => <StoreMessageKind t={r} /> },
          { key: 'entries', header: '주고받은 글', cell: (r) => <StoreMessageEntries t={r} viewer="store" /> },
          {
            key: 'status',
            header: '상태',
            cell: (r) => (r.status === 'closed' ? <Badge>처리 완료</Badge> : r.awaitingReply ? <Badge tone="warn">답할 차례</Badge> : <Badge tone="ok">답함</Badge>),
          },
          { key: 'lastAt', header: '마지막 글', sort: (r) => r.lastAt, cell: (r) => formatDate(r.lastAt) },
        ]}
        menu={(r) => ({
          name: '고객 문의',
          inline: { label: '답하기', onClick: () => reply(r) },
          actions: [
            { label: '예약 확인', hidden: r.reservation !== 'requested', onClick: () => reserve(r, 'confirm') },
            { label: '방문 구매 완료', hidden: r.reservation !== 'requested' && r.reservation !== 'confirmed', onClick: () => reserve(r, 'complete') },
            { label: '예약 거절', danger: true, hidden: r.reservation !== 'requested' && r.reservation !== 'confirmed', onClick: () => reserve(r, 'cancel') },
            {
              label: '처리 완료',
              hidden: r.status === 'closed',
              confirm: '이 문의를 처리 완료로 닫을까요? 손님이 다시 쓰면 다시 열립니다.',
              onClick: () =>
                action.run(async () => {
                  await api(`/api/org/store-messages/${r.id}/close`, { method: 'POST', org: m.orgId });
                  await list.reload();
                }),
            },
          ],
        })}
      />
    </ListWorkspace>
  );
}
