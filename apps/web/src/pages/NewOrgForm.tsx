import { orgKinds, type OrgKind } from '@o4o-retail/shared';
import { useState } from 'react';
import { api, kindLabel } from '../api';
import { ErrorNote, useAction } from '../ui';
import { ParticipationConsent } from './Policies';

const kindHelp: Record<OrgKind, string> = {
  store: '오프라인 전문매장. 한 매장이 여러 협업체(협동조합·상인회 등)에 참여할 수 있습니다.',
  supplier: '매장 또는 협업체와 거래하는 공급자.',
  cooperative: '협동조합·상인회 등 매장들이 함께 운영하는 협업체. 가입 기준과 사업은 협업체가 정합니다.',
};

export function NewOrgForm({ onCreated }: { onCreated: (id: string) => Promise<void> }) {
  const [kind, setKind] = useState<OrgKind>(() => {
    // 공개 화면의 역할별 시작에서 넘어오면 그 종류를 미리 고른다
    const want = new URLSearchParams(window.location.search).get('apply');
    return (orgKinds as readonly string[]).includes(want ?? '') ? (want as OrgKind) : 'store';
  });
  const [name, setName] = useState('');
  const [profile, setProfile] = useState({ bizNo: '', ceoName: '', phone: '', address: '' });
  const set = (k: keyof typeof profile) => (e: React.ChangeEvent<HTMLInputElement>) => setProfile({ ...profile, [k]: e.target.value });
  const [consent, setConsent] = useState<{ ids: string[]; ok: boolean }>({ ids: [], ok: false });
  const action = useAction();

  return (
    <div className="page narrow">
      <header className="page-head">
        <h1>사업체 신청</h1>
      </header>
      <p className="lead">신청한 사업체는 운영자 승인 후 이용할 수 있습니다. 신청한 분이 경영자가 됩니다.</p>
      <form
        className="form card"
        onSubmit={async (e) => {
          e.preventDefault();
          await action.run(async () => {
            const org = await api<{ id: string }>('/api/organizations', { method: 'POST', body: { kind, name, profile, policyDocumentIds: consent.ids } });
            await onCreated(org.id);
          });
        }}
      >
        <fieldset className="choice">
          <legend>사업체 종류</legend>
          {orgKinds.map((k) => (
            <label key={k} className={`choice-item ${kind === k ? 'is-active' : ''}`}>
              <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} />
              <strong>{kindLabel[k]}</strong>
              <small>{kindHelp[k]}</small>
            </label>
          ))}
        </fieldset>
        <label>
          사업체 이름
          <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
        </label>
        <details className="optional">
          <summary>사업체 정보(선택) — 적어 두면 승인이 빨라집니다</summary>
          <label>
            사업자등록번호
            <input value={profile.bizNo} onChange={set('bizNo')} inputMode="numeric" placeholder="000-00-00000" maxLength={12} />
          </label>
          <label>
            대표자
            <input value={profile.ceoName} onChange={set('ceoName')} maxLength={50} />
          </label>
          <label>
            사업장 전화
            <input value={profile.phone} onChange={set('phone')} inputMode="tel" maxLength={30} />
          </label>
          <label>
            사업장 주소{kind === 'store' && ' (발주 배송지로 쓰입니다)'}
            <input value={profile.address} onChange={set('address')} maxLength={200} />
          </label>
          <p className="small muted">나중에 ‘사업체 정보’에서 고칠 수 있습니다.</p>
        </details>
        <ParticipationConsent audience={kind} onChange={setConsent} />
        <ErrorNote error={action.error} />
        <button className="btn btn-primary" disabled={action.busy || !consent.ok}>
          신청하기
        </button>
      </form>
    </div>
  );
}
