import { activityLabel, type AdminPage } from '@o4o-retail/shared';
import { useState } from 'react';
import { api } from '../api';
import { HistoryList, type HistoryRow } from '../parts/AdminTask';
import { DataTable, Field, ListWorkspace, Pagination, formatDate, listState, useListQuery, useLoad } from '../ui';

/** 운영 홈 '내가 처리한 일'(최근 것부터, 쪽 나누기) */
export function MyHandled() {
  const [page, setPage] = useState(1);
  const list = useLoad(() => api<AdminPage<HistoryRow>>(`/api/admin/history/mine?size=10&page=${page}`), [page]);
  return (
    <ListWorkspace
      title="내가 처리한 일"
      {...listState(list)}
      isEmpty={!list.data?.items.length}
      emptyMessage="아직 처리한 일이 없습니다."
      pagination={list.data && <Pagination page={list.data.page} total={list.data.total} size={list.data.size} onChange={setPage} />}
    >
      {list.data && <HistoryList rows={list.data.items} empty="아직 처리한 일이 없습니다." />}
    </ListWorkspace>
  );
}

const detailText = (d: Record<string, unknown> | null) => {
  if (!d) return '';
  return Object.entries(d)
    .filter(([, v]) => v != null && v !== '')
    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
    .join(' · ');
};

/** 감사 기록 조회(전체 관리자, A4): 동작·대상·사람·기간으로 찾고 쪽으로 나눠 본다 */
export function AdminAudit() {
  const [q, setQ, reset] = useListQuery('audit', { action: '', targetType: '', targetId: '', actor: '', from: '', to: '', page: '1' });
  const params = new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][]);
  const list = useLoad(() => api<AdminPage<HistoryRow & { orgId: string | null }>>(`/api/admin/audit?size=50&${params.toString()}`), [params.toString()]);
  const [draft, setDraft] = useState(q);
  const apply = () => setQ({ ...draft, page: '1' });
  return (
    <ListWorkspace
      title="감사 기록"
      aside={list.data && `전체 ${list.data.total.toLocaleString()}건`}
      {...listState(list)}
      isEmpty={!list.data?.items.length}
      filterActive={!!(q.action || q.targetType || q.targetId || q.actor || q.from || q.to)}
      emptyMessage="감사 기록이 없습니다."
      noResultsMessage="조건에 맞는 기록이 없습니다."
      filterLabel="감사 기록 찾기"
      pagination={list.data && <Pagination page={list.data.page} total={list.data.total} size={list.data.size} onChange={(p) => setQ({ page: String(p) })} />}
      filters={
      <form
        className="form form-inline"
        onSubmit={(e) => {
          e.preventDefault();
          apply();
        }}
      >
        <Field label="동작(앞부분)">
          <input value={draft.action} placeholder="organization." onChange={(e) => setDraft({ ...draft, action: e.target.value })} />
        </Field>
        <Field label="대상 종류">
          <input value={draft.targetType} placeholder="organization" onChange={(e) => setDraft({ ...draft, targetType: e.target.value })} />
        </Field>
        <Field label="대상 ID">
          <input value={draft.targetId} onChange={(e) => setDraft({ ...draft, targetId: e.target.value })} />
        </Field>
        <Field label="처리한 사람 ID">
          <input value={draft.actor} onChange={(e) => setDraft({ ...draft, actor: e.target.value })} />
        </Field>
        <Field label="시작일">
          <input type="date" value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
        </Field>
        <Field label="종료일">
          <input type="date" value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
        </Field>
        <button type="submit" className="btn btn-primary">
          찾기
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            reset();
            setDraft({ action: '', targetType: '', targetId: '', actor: '', from: '', to: '', page: '1' });
          }}
        >
          조건 지우기
        </button>
      </form>
      }
    >
      <DataTable
        rows={list.data?.items ?? []}
        rowKey={(r) => r.id}
        caption="감사 기록"
        columns={[
          { key: 'what', header: '동작', cell: (r) => (
            <>
              {activityLabel(r.action)}
              <div className="muted small mono pre">{r.action}</div>
            </>
          ) },
          { key: 'who', header: '처리한 사람', cell: (r) => r.actorName ?? (r.actorUserId ? '탈퇴 회원' : '자동 처리') },
          { key: 'target', header: '대상', cell: (r) => (
            <button type="button" className="link small mono" onClick={() => { setDraft({ ...draft, targetType: r.targetType, targetId: r.targetId }); setQ({ targetType: r.targetType, targetId: r.targetId, page: '1' }); }}>
              {r.targetType}/{r.targetId.slice(0, 8)}
            </button>
          ) },
          { key: 'detail', header: '내용', cell: (r) => <span className="small pre">{detailText(r.detail)}</span> },
          { key: 'when', header: '시각', cell: (r) => <span className="small">{formatDate(r.createdAt)}</span> },
        ]}
      />
    </ListWorkspace>
  );
}
