import { useState } from 'react';
import { api, type MembershipView } from '../api';
import { Badge, DataTable, ErrorNote, ListWorkspace, formatDate, listState, promptDialog, useAction, useLoad, usePage } from '../ui';

interface StoreMessage {
  id: string;
  body: string;
  reply: string | null;
  createdAt: string;
  repliedAt: string | null;
}

/** 고객 문의: AI 대화(모두의 AI)에서 손님이 보낸 문의. 손님은 '고객'으로만 보이고 답변은 그 대화로 전달된다 */
export function CustomerMessages({ m }: { m: MembershipView }) {
  const [open, setOpen] = useState(true);
  const list = useLoad(() => api<{ items: StoreMessage[] }>(`/api/org/store-messages?open=${open ? '1' : '0'}`, { org: m.orgId }).then((r) => r.items), [m.orgId, open]);
  const action = useAction();
  const page = usePage(list.data, [m.orgId, open]);
  return (
    <ListWorkspace
      title="고객 문의"
      {...listState(list)}
      isEmpty={!list.data?.length}
      emptyMessage={open ? '답할 문의가 없습니다.' : '받은 문의가 없습니다.'}
      filters={
        <div className="tabs tabs-sm" role="tablist">
          {[true, false].map((o) => (
            <button key={String(o)} role="tab" aria-selected={open === o} className={open === o ? 'is-active' : ''} onClick={() => setOpen(o)}>
              {o ? '답변 대기' : '전체'}
            </button>
          ))}
        </div>
      }
      actions={
        <button className="btn btn-sm" onClick={() => void list.reload()}>
          새로 보기
        </button>
      }
      pagination={page.pagination}
    >
      <p className="muted small">손님이 AI 대화에서 매장에 보낸 문의입니다. 답변은 손님의 AI 대화로 전달되며, 연락처는 받지 않습니다. 답변은 한 번만 보낼 수 있습니다.</p>
      <ErrorNote error={action.error} />
      <DataTable
        caption="고객 문의"
        rows={page.rows}
        rowKey={(r) => r.id}
        columns={[
          { key: 'body', header: '문의', cell: (r) => r.body },
          { key: 'reply', header: '답변', cell: (r) => (r.reply ? r.reply : <Badge tone="warn">답변 대기</Badge>) },
          { key: 'createdAt', header: '받은 때', sort: (r) => r.createdAt, cell: (r) => formatDate(r.createdAt) },
        ]}
        menu={(r) => ({
          name: '고객 문의',
          actions: [],
          inline: {
            label: '답하기',
            hidden: !!r.repliedAt,
            onClick: () =>
              action.run(async () => {
                const reply = await promptDialog(`문의: ${r.body}`, { label: '답변', required: true, minLength: 1, maxLength: 1000, multiline: true, confirmLabel: '보내기' });
                if (!reply) return;
                await api(`/api/org/store-messages/${r.id}/reply`, { method: 'POST', org: m.orgId, body: { reply } });
                await list.reload();
              }),
          },
        })}
      />
    </ListWorkspace>
  );
}
