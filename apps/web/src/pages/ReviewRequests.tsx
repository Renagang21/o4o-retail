import { useState } from 'react';
import { api } from '../api';
import { ErrorNote, formatDate, promptDialog, useAction, useLoad } from '../ui';

interface ReviewRequest {
  kind: string;
  kindLabel: string;
  targetId: string;
  title: string;
  reason: string | null;
  orgId: string;
  orgName: string;
  updatedAt: string;
}

/**
 * 운영자 보완 요청(IR 12-3): 내가 관리하는 사업체의 신청(사업 참여·상품 검수 등)에 운영자가 보완을 요청하면 여기 보인다.
 * 고친 뒤 '보완했습니다'를 보내면 운영자 할 일로 다시 돌아간다. 요청이 없으면 아무것도 그리지 않는다.
 */
export function ReviewRequests() {
  const list = useLoad(() => api<{ items: ReviewRequest[] }>('/api/me/review-requests'), []);
  const action = useAction();
  const [sent, setSent] = useState<string | null>(null);
  const items = list.data?.items ?? [];
  if (items.length === 0 && !list.error && !sent) return null;
  const reply = async (r: ReviewRequest) => {
    const note = await promptDialog(`「${r.title}」 보완 내용을 운영자에게 알립니다. 다시 검토 대기로 돌아갑니다.`, { label: '보완한 내용', required: true, multiline: true, confirmLabel: '보완했습니다' });
    if (!note) return;
    void action.run(async () => {
      await api(`/api/me/review-requests/${r.kind}/${r.targetId}/resubmit`, { method: 'POST', body: { note } });
      setSent(`「${r.title}」 보완 내용을 보냈습니다. 운영자가 다시 검토합니다.`);
      await list.reload();
    });
  };
  return (
    <section className="note note-warn" aria-label="운영자 보완 요청">
      <strong>운영자 보완 요청</strong>
      <ErrorNote error={action.error ?? list.error} loads={[list]} />
      {sent && <p className="small">{sent}</p>}
      <ul className="review-requests">
        {items.map((r) => (
          <li key={`${r.kind}:${r.targetId}`}>
            <div>
              {r.orgName} · {r.kindLabel} 「{r.title}」 <span className="muted small">{formatDate(r.updatedAt)}</span>
            </div>
            {r.reason && <div className="small">요청 내용: {r.reason}</div>}
            <button type="button" className="btn btn-sm" disabled={action.busy} onClick={() => void reply(r)}>
              보완했습니다
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
