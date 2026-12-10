import { api } from '../api';
import { Badge, ErrorNote, Section, formatDate, useLoad } from '../ui';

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
    <Section title="정기 작업" aside={<span className="muted small">마지막 성공 기준</span>}>
      <ErrorNote error={jobs.error} loads={[jobs]} />
      {jobs.data && (
        <table className="table table-cards">
          <thead>
            <tr>
              <th>작업</th>
              <th>마지막 성공</th>
              <th>마지막 실행</th>
              <th>7일 실패</th>
            </tr>
          </thead>
          <tbody>
            {jobs.data.jobs.map((j) => (
              <tr key={j.job}>
                <td>
                  {j.label} {j.stale && <Badge tone="warn">늦음</Badge>}
                </td>
                <td className="small">{j.lastOkAt ? formatDate(j.lastOkAt) : '기록 없음'}</td>
                <td className="small">
                  {j.lastStartedAt ? formatDate(j.lastStartedAt) : '—'}{' '}
                  {j.lastStatus === 'failed' && <Badge tone="bad">실패</Badge>}
                  {j.lastError && <div className="muted small">{j.lastError}</div>}
                </td>
                <td>{j.failures7d}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  );
}
