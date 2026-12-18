import type { AiSettings } from '@o4o-retail/shared';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { Badge, DataTable, ErrorNote, ListWorkspace, Section, formatWon, listState, useAction, useLoad, usePage, useListQuery } from '../ui';

interface UsageRow {
  orgId: string;
  orgName: string;
  kind: string;
  model: string;
  requests: number;
  failed: number;
  inputTokens: number;
  outputTokens: number;
  units: number;
  toolCalls: number;
  costWon: number | null;
  unpriced: number;
}

/** 운영자: 업무 AI 제공자·모델·음성·한도·단가, 사용량·비용 */
export function AdminAi({ usageOnly = false }: { usageOnly?: boolean }) {
  // 이용 현황 담당 운영자는 사용량만 본다(설정은 전체 관리자 업무 admin.ai)
  const cur = useLoad(
    () => (usageOnly ? Promise.resolve(null) : api<{ settings: AiSettings; keyConfigured: boolean; voiceConfigured: boolean }>('/api/admin/ai/settings')),
    [usageOnly],
  );
  // 조회 월은 주소(?aiusage.month=)에 남는다(기본은 이번 달, 한국 시각)
  const [lq, setLq] = useListQuery('aiusage', { month: new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 7) });
  const month = lq.month;
  const setMonth = (v: string) => setLq({ month: v });
  const usage = useLoad(() => api<{ month: string; rows: UsageRow[]; totals: { requests: number; costWon: number; unpriced: number } }>(`/api/admin/ai/usage?month=${month}`), [month]);
  const page = usePage(usage.data?.rows, month);
  const [form, setForm] = useState<AiSettings | null>(null);
  const [price, setPrice] = useState({ input: '', output: '' });
  const [saved, setSaved] = useState(false);
  const action = useAction();
  useEffect(() => {
    if (!cur.data) return;
    setForm(cur.data.settings);
    const p = cur.data.settings.pricing[cur.data.settings.model];
    setPrice({ input: p ? String(p.inputUsdPerMTok) : '', output: p ? String(p.outputUsdPerMTok) : '' });
  }, [cur.data]);
  const save = () =>
    action.run(async () => {
      if (!form) return;
      const pricing = { ...form.pricing };
      if (price.input !== '' && price.output !== '') pricing[form.model] = { inputUsdPerMTok: Number(price.input), outputUsdPerMTok: Number(price.output) };
      await api('/api/admin/ai/settings', { method: 'POST', body: { ...form, pricing } });
      setSaved(true);
      await cur.reload();
    });
  return (
    <>
      {!usageOnly && (
      <Section
        title="업무 AI 설정"
        aside={
          <span>
            <Badge tone={cur.data?.keyConfigured ? 'ok' : 'warn'}>{cur.data?.keyConfigured ? 'Google AI 키 연결됨' : 'Google AI 키 없음'}</Badge>{' '}
            <Badge tone={cur.data?.voiceConfigured ? 'ok' : 'neutral'}>{cur.data?.voiceConfigured ? 'Google 음성 사용 가능' : 'Google 음성 미설정'}</Badge>
          </span>
        }
      >
        <p className="lead">매장·공급자 화면의 업무 AI 와 외부 AI 는 같은 업무 기능·권한을 씁니다. 키는 서버 환경변수로만 넣습니다.</p>
        {form && (
          <div className="form grid-2">
            <label className="check">
              <input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} /> 업무 AI 켜기
            </label>
            <label>
              제공자
              <select value={form.provider} onChange={() => undefined}>
                <option value="google">Google AI (Gemini)</option>
              </select>
            </label>
            <label>
              모델
              <input value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value.trim() })} />
            </label>
            <label>
              음성
              <select value={form.voiceMode} onChange={(e) => setForm({ ...form, voiceMode: e.target.value as AiSettings['voiceMode'] })}>
                <option value="browser">브라우저 음성 (추가 비용 없음)</option>
                <option value="google">Google 음성 인식·합성</option>
              </select>
            </label>
            <label>
              사업체별 월 요청 한도
              <input inputMode="numeric" value={form.monthlyRequestsPerOrg} onChange={(e) => setForm({ ...form, monthlyRequestsPerOrg: Number(e.target.value.replace(/\D/g, '') || 0) })} />
            </label>
            <label>
              환율 (원/USD)
              <input inputMode="numeric" value={form.usdKrw} onChange={(e) => setForm({ ...form, usdKrw: Number(e.target.value.replace(/\D/g, '') || 0) })} />
            </label>
            <label>
              입력 단가 (USD / 1백만 토큰)
              <input inputMode="decimal" value={price.input} placeholder="미설정" onChange={(e) => setPrice({ ...price, input: e.target.value })} />
            </label>
            <label>
              출력 단가 (USD / 1백만 토큰)
              <input inputMode="decimal" value={price.output} placeholder="미설정" onChange={(e) => setPrice({ ...price, output: e.target.value })} />
            </label>
            <label className="check">
              <input type="checkbox" checked={false} disabled /> 모두의 AI 병용 <span className="small muted">(공식 연결 규격 확인 전 — 켤 수 없음)</span>
            </label>
            <label>
              모두의 AI 메모
              <input value={form.modu.note} maxLength={500} onChange={(e) => setForm({ ...form, modu: { enabled: false, note: e.target.value } })} />
            </label>
          </div>
        )}
        <ErrorNote error={cur.error ?? action.error} loads={[cur]} />
        <div className="row-actions">
          <button className="btn btn-primary" disabled={action.busy || !form} onClick={() => void save()}>
            저장
          </button>
          {saved && <span className="small muted">저장했습니다.</span>}
        </div>
      </Section>
      )}
      <ListWorkspace
        title="업무 AI 사용량·비용"
        {...listState(usage)}
        isEmpty={!usage.data?.rows.length}
        emptyMessage="이 달 사용 기록이 없습니다."
        filters={<input aria-label="조회 월" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />}
        pagination={page.pagination}
      >
        {usage.data && (
          <p className="small">
            {usage.data.month} · 요청 {usage.data.totals.requests.toLocaleString()}건 · 비용 약 {formatWon(usage.data.totals.costWon)}
            {usage.data.totals.unpriced > 0 && ` (단가 미설정 ${usage.data.totals.unpriced}건 제외)`}
          </p>
        )}
        <DataTable
          caption="업무 AI 사용량"
          rows={page.rows}
          rowKey={(r) => `${r.orgId}-${r.kind}-${r.model}`}
          columns={[
            { key: 'org', header: '사업체', cell: (r) => r.orgName, sort: (r) => r.orgName },
            { key: 'kind', header: '종류', className: 'small', cell: (r) => `${{ chat: '대화', stt: '음성 인식', tts: '음성 응답' }[r.kind] ?? r.kind} · ${r.model}` },
            { key: 'requests', header: '요청 (실패)', num: true, cell: (r) => `${r.requests} (${r.failed})`, sort: (r) => r.requests },
            { key: 'tokens', header: '입력/출력 토큰', num: true, cell: (r) => `${r.inputTokens.toLocaleString()} / ${r.outputTokens.toLocaleString()}` },
            { key: 'units', header: '도구 호출·음성', num: true, cell: (r) => (r.kind === 'chat' ? r.toolCalls : r.units) },
            {
              key: 'cost',
              header: '비용',
              num: true,
              cell: (r) => (r.costWon == null ? (r.kind === 'chat' ? <Badge tone="warn">단가 미설정</Badge> : '—') : formatWon(r.costWon)),
              sort: (r) => r.costWon,
            },
          ]}
        />
      </ListWorkspace>
    </>
  );
}
