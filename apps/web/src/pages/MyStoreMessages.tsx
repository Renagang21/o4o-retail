import { api } from '../api';
import { StoreMessageEntries, StoreMessageKind, threadText, type StoreMessageThread } from '../parts/storeMessages';
import { Badge, DataTable, ErrorNote, ListWorkspace, formatDate, listState, promptDialog, useAction, useLoad, usePage } from '../ui';

interface MyThread extends StoreMessageThread {
  store: { name: string; slug: string | null };
  storeReplied: boolean;
}

/**
 * My Home 내 문의: AI 대화(모두의 AI)에서 매장에 보낸 문의·상품 구비 요청·방문 구매 예약과 매장 답변.
 * 같은 문의에 이어 쓸 수 있다(닫힌 문의도 다시 열린다). 새 문의는 AI 대화에서 보낸다.
 */
export function MyStoreMessages() {
  const list = useLoad(() => api<{ items: MyThread[] }>('/api/me/store-messages').then((r) => r.items), []);
  const action = useAction();
  const page = usePage(list.data, []);
  return (
    <ListWorkspace
      title="내 문의"
      {...listState(list)}
      isEmpty={!list.data?.length}
      emptyMessage="매장에 보낸 문의가 없습니다. AI 대화에서 매장을 찾아 문의하거나 상품을 들여 달라고 요청할 수 있습니다."
      actions={
        <button className="btn btn-sm" onClick={() => void list.reload()}>
          새로 보기
        </button>
      }
      pagination={page.pagination}
    >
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
