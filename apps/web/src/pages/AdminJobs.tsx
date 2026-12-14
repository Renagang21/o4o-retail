import { api } from '../api';
import { Badge, DataTable, ListWorkspace, formatDate, listState, useLoad } from '../ui';

interface JobRow {
  job: string;
  label: string;
  lastStatus: 'running' | 'ok' | 'failed' | null;
  lastStartedAt: string | null;
  lastError: string | null;
  lastOkAt: string | null;
  failures7d: number;
  stale: boolean;
}

/**
 * 운영자: 정기 작업(자동결제·메일·파일 정리·마감 알림)이 제때 성공했는지.
 * ‘늦음’ 은 기대 주기보다 오래 성공 기록이 없다는 뜻이다(Cloud Scheduler·작업 로그를 확인).
 */
export function AdminJobs() {
  const jobs = useLoad(() => api<{ jobs: JobRow[] }>('/api/admin/jobs'), []);
  return (
    <ListWorkspace
      title="정기 작업"
      aside="마지막 성공 기준"
      {...listState(jobs)}
      isEmpty={!jobs.data?.jobs.length}
      emptyMessage="등록된 정기 작업이 없습니다."
    >
      <DataTable
        caption="정기 작업"
        rows={jobs.data?.jobs ?? []}
        rowKey={(j) => j.job}
        columns={[
          {
            key: 'job',
            header: '작업',
            cell: (j) => (
              <>
                {j.label}
                {j.lastError && <div className="muted small">{j.lastError}</div>}
              </>
            ),
          },
          { key: 'failures', header: '7일 실패', num: true, cell: (j) => j.failures7d, sort: (j) => j.failures7d },
          {
            key: 'state',
            header: '상태',
            cell: (j) =>
              j.lastStatus === 'failed' ? (
                <Badge tone="bad">실패</Badge>
              ) : j.stale ? (
                <Badge tone="warn">늦음</Badge>
              ) : j.lastStatus === 'running' ? (
                <Badge>실행 중</Badge>
              ) : j.lastStatus === 'ok' ? (
                <Badge tone="ok">정상</Badge>
              ) : (
                <Badge>기록 없음</Badge>
              ),
          },
          { key: 'ok', header: '마지막 성공', className: 'small', cell: (j) => (j.lastOkAt ? formatDate(j.lastOkAt) : '기록 없음'), sort: (j) => j.lastOkAt },
          { key: 'started', header: '마지막 실행', className: 'small', cell: (j) => (j.lastStartedAt ? formatDate(j.lastStartedAt) : '—'), sort: (j) => j.lastStartedAt },
        ]}
      />
    </ListWorkspace>
  );
}
