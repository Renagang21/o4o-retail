import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { Field } from '../parts/Field';
import { ErrorNote, formatDate, promptDialog, useAction, useLoad } from '../ui';

type OrgProfile = { name: string; bizNo: string | null; ceoName: string | null; phone: string | null; address: string | null };
const profileFields: [keyof OrgProfile, string, number][] = [
  ['name', '사업체 이름', 120],
  ['bizNo', '사업자등록번호', 12],
  ['ceoName', '대표자', 50],
  ['phone', '사업장 전화', 30],
  ['address', '사업장 주소', 200],
];

interface ReviewRequest {
  kind: string;
  kindLabel: string;
  targetId: string;
  title: string;
  reason: string | null;
  orgId: string;
  orgName: string;
  updatedAt: string;
  /** 사업 참여 신청 보완이면 신청 때 적은 사업체 정보 */
  profile?: OrgProfile;
}

/**
 * 운영자 보완 요청(IR 12-3): 내가 관리하는 사업체의 신청(사업 참여·상품 검수 등)에 운영자가 보완을 요청하면 여기 보인다.
 * 고친 뒤 '보완했습니다'를 보내면 운영자 할 일로 다시 돌아간다. 사업 참여 신청은 승인 전이라 사업체 정보 화면을 쓸 수 없어
 * 여기서 신청 때 적은 정보를 고쳐 함께 보낸다. 요청이 없으면 아무것도 그리지 않는다.
 */
export function ReviewRequests() {
  const list = useLoad(() => api<{ items: ReviewRequest[] }>('/api/me/review-requests'), []);
  const action = useAction();
  const [sent, setSent] = useState<string | null>(null);
  /** 사업체 정보를 고쳐 답하는 중인 신청 */
  const [editing, setEditing] = useState<string | null>(null);
  const items = list.data?.items ?? [];
  if (items.length === 0 && !list.error && !sent) return null;
  const send = (r: ReviewRequest, body: { note: string; profile?: Partial<OrgProfile> }) =>
    action.run(async () => {
      await api(`/api/me/review-requests/${r.kind}/${r.targetId}/resubmit`, { method: 'POST', body });
      setSent(`「${r.title}」 보완 내용을 보냈습니다. 운영자가 다시 검토합니다.`);
      setEditing(null);
      await list.reload();
    });
  /** 사업 참여 신청: 바뀐 칸만 보낸다 */
  const submitProfile = (r: ReviewRequest) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const profile: Partial<OrgProfile> = {};
    for (const [k] of profileFields) {
      const v = String(f.get(k) ?? '').trim();
      if (v !== (r.profile?.[k] ?? '')) (profile as Record<string, string>)[k] = v;
    }
    void send(r, { note: String(f.get('note') ?? ''), ...(Object.keys(profile).length ? { profile } : {}) });
  };
  const reply = async (r: ReviewRequest) => {
    if (r.profile) return setEditing(`${r.kind}:${r.targetId}`);
    const note = await promptDialog(`「${r.title}」 보완 내용을 운영자에게 알립니다. 다시 검토 대기로 돌아갑니다.`, { label: '보완한 내용', required: true, multiline: true, confirmLabel: '보완했습니다' });
    if (!note) return;
    void send(r, { note });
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
            {r.profile && editing === `${r.kind}:${r.targetId}` ? (
              <form className="form" onSubmit={submitProfile(r)}>
                {profileFields.map(([k, label, max]) => (
                  <Field key={k} label={label} required={k === 'name'}>
                    <input name={k} defaultValue={r.profile?.[k] ?? ''} maxLength={max} required={k === 'name'} />
                  </Field>
                ))}
                <Field label="운영자에게 남길 말" required>
                  <textarea name="note" required minLength={2} maxLength={500} rows={2} />
                </Field>
                <div className="row">
                  <button className="btn btn-primary btn-sm" disabled={action.busy}>
                    보완해서 보내기
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => setEditing(null)}>
                    닫기
                  </button>
                </div>
              </form>
            ) : (
              <button type="button" className="btn btn-sm" disabled={action.busy} onClick={() => void reply(r)}>
                {r.profile ? '사업체 정보 고치기' : '보완했습니다'}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
