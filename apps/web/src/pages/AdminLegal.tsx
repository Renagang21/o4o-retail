import { policyKindLabel, policyKinds, type PgReadinessKey, type PolicyKind } from '@o4o-retail/shared';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { Badge, ErrorNote, Section, formatDate, useAction, useLoad } from '../ui';

interface PolicyRow {
  id: string;
  kind: PolicyKind;
  version: number;
  title: string;
  status: 'draft' | 'published' | 'archived';
  effectiveDate: string;
  requiresReacceptance: boolean;
  publishedAt: string | null;
  accepted: number;
}

const today = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

/** 운영자: 약관 판 작성·게시, 하단 사업자 정보 */
export function AdminLegal() {
  const list = useLoad(() => api<PolicyRow[]>('/api/admin/policies'), []);
  const action = useAction();
  const [ver, setVer] = useState(0);
  const [form, setForm] = useState<{ kind: PolicyKind; title: string; content: string; effectiveDate: string; changeReason: string; requiresReacceptance: boolean } | null>(null);
  const save = () =>
    action.run(async () => {
      await api('/api/admin/policies', { method: 'POST', body: form });
      setForm(null);
      await list.reload();
    });
  const publish = (id: string) =>
    action.run(async () => {
      await api(`/api/admin/policies/${id}/publish`, { method: 'POST' });
      await list.reload();
      setVer((n) => n + 1);
    });
  return (
    <>
      <PgReadiness version={ver} />
      <Section
        title="이용약관 · 개인정보처리방침 · 해지·환불 정책"
        aside={
          <button className="btn btn-sm" onClick={() => setForm({ kind: 'terms', title: '이용약관', content: '', effectiveDate: today(), changeReason: '', requiresReacceptance: false })}>
            새 판 작성
          </button>
        }
      >
        <p className="lead">게시한 판은 고치지 않습니다. 바꿀 때는 새 판을 만들어 게시하고, 기존 이용자의 동의가 필요한 변경이면 ‘다시 동의’를 켭니다.</p>
        <ErrorNote error={list.error ?? action.error} />
        {form && (
          <div className="review">
            <div className="form">
              <label>
                종류
                <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as PolicyKind, title: policyKindLabel[e.target.value as PolicyKind] })}>
                  {policyKinds.map((k) => (
                    <option key={k} value={k}>
                      {policyKindLabel[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                제목
                <input value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} />
              </label>
              <label>
                시행일
                <input type="date" value={form.effectiveDate} onChange={(e) => setForm({ ...form, effectiveDate: e.target.value })} />
              </label>
              <label>
                본문
                <textarea rows={10} value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} />
              </label>
              <label>
                변경 사유
                <input value={form.changeReason} maxLength={500} onChange={(e) => setForm({ ...form, changeReason: e.target.value })} />
              </label>
              <label className="check">
                <input type="checkbox" checked={form.requiresReacceptance} onChange={(e) => setForm({ ...form, requiresReacceptance: e.target.checked })} />
                기존 이용자도 다시 동의해야 함
              </label>
            </div>
            <div className="row-actions">
              <button className="btn btn-primary" disabled={action.busy || form.content.trim().length < 10} onClick={() => void save()}>
                작성 중으로 저장
              </button>
              <button className="btn" onClick={() => setForm(null)}>
                취소
              </button>
            </div>
          </div>
        )}
        <table className="table">
          <tbody>
            {list.data?.map((d) => (
              <tr key={d.id}>
                <td>
                  {policyKindLabel[d.kind]} 제{d.version}판 <span className="small muted">시행 {d.effectiveDate}</span>
                  {d.requiresReacceptance && <Badge tone="warn">다시 동의</Badge>}
                </td>
                <td>
                  <Badge tone={d.status === 'published' ? 'ok' : 'neutral'}>{{ draft: '작성 중', published: '게시 중', archived: '이전 판' }[d.status]}</Badge>
                  {d.publishedAt && <span className="small muted"> {formatDate(d.publishedAt)}</span>}
                </td>
                <td className="num small">동의 {d.accepted}명</td>
                <td className="actions">
                  {d.status === 'draft' && (
                    <button className="btn btn-sm btn-primary" disabled={action.busy} onClick={() => void publish(d.id)}>
                      게시
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      <LegalProfileForm onSaved={() => setVer((n) => n + 1)} />
    </>
  );
}

const fields: [string, string][] = [
  ['companyName', '상호'],
  ['representative', '대표자'],
  ['bizNo', '사업자등록번호'],
  ['mailOrderNo', '통신판매업 신고번호'],
  ['address', '주소'],
  ['phone', '고객센터 전화'],
  ['fax', '팩스(선택)'],
  ['email', '고객센터 이메일'],
  ['privacyOfficer', '개인정보 보호책임자'],
  ['hosting', '호스팅 제공자'],
  ['supportHours', '고객센터 운영시간'],
];

const readinessLabel: Record<PgReadinessKey, string> = {
  'profile.companyName': '상호',
  'profile.representative': '대표자',
  'profile.bizNo': '사업자등록번호',
  'profile.mailOrderNo': '통신판매업 신고번호',
  'profile.address': '사업장 주소',
  'profile.phone': '고객센터 전화',
  'profile.email': '고객센터 이메일',
  'profile.privacyOfficer': '개인정보 보호책임자',
  'profile.supportHours': '고객센터 운영시간',
  'policy.terms': '이용약관 게시',
  'policy.privacy': '개인정보처리방침 게시',
  'policy.refund': '해지·환불 정책 게시',
  price: '월 이용료 설정(구독 관리)',
  toss: '토스 결제 키 설정(배포 환경)',
};

/** PG(토스페이먼츠) 가맹 심사 전에 공개 화면에 있어야 할 것 */
function PgReadiness({ version }: { version: number }) {
  const data = useLoad(() => api<{ items: { key: PgReadinessKey; ok: boolean }[]; ready: boolean }>('/api/admin/pg-readiness'), [version]);
  const v = data.data;
  return (
    <Section title="PG 신청 전 점검" aside={v && <Badge tone={v.ready ? 'ok' : 'warn'}>{v.ready ? '준비됨' : '빠진 항목 있음'}</Badge>}>
      <p className="lead">
        결제대행사 심사는 공개 화면(하단 사업자 정보·이용요금·해지·환불 정책·고객센터)을 봅니다. 빠진 항목을 채운 뒤 신청하세요.{' '}
        <a href="/pricing" target="_blank" rel="noopener">
          이용요금 화면
        </a>
      </p>
      <ErrorNote error={data.error} />
      {v && (
        <ul className="readiness">
          {v.items.map((i) => (
            <li key={i.key}>
              <Badge tone={i.ok ? 'ok' : 'bad'}>{i.ok ? '됨' : '없음'}</Badge> {readinessLabel[i.key]}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function LegalProfileForm({ onSaved }: { onSaved: () => void }) {
  const data = useLoad(() => api<Record<string, string>>('/api/admin/legal-profile'), []);
  const [form, setForm] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const action = useAction();
  useEffect(() => {
    if (data.data) setForm(data.data);
  }, [data.data]);
  return (
    <Section title="하단 사업자 정보">
      <p className="lead">공개 화면 하단에 보입니다. 비운 항목은 표시하지 않습니다.</p>
      <div className="form grid-2">
        {fields.map(([k, label]) => (
          <label key={k}>
            {label}
            <input value={form[k] ?? ''} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
          </label>
        ))}
      </div>
      <ErrorNote error={data.error ?? action.error} />
      <div className="row-actions">
        <button
          className="btn btn-primary"
          disabled={action.busy}
          onClick={() =>
            void action.run(async () => {
              await api('/api/admin/legal-profile', { method: 'POST', body: form });
              setSaved(true);
              onSaved();
            })
          }
        >
          저장
        </button>
        {saved && <span className="small muted">저장했습니다.</span>}
      </div>
    </Section>
  );
}
