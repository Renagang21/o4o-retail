import { api } from '../api';
import { KakaoConnect } from '../parts/KakaoConnect';
import { Badge, Empty, ErrorNote, Section, useLoad } from '../ui';

interface OpsAlert {
  key: string;
  level: 'urgent' | 'pending';
  message: string;
  path: string;
}

/**
 * 운영자 알림: 지금 확인할 일(작업 실패·지연은 급함, 처리 대기는 요약).
 * 같은 내용이 10분마다 판단되어 이메일과(연결했으면) 운영자 본인 카카오톡으로도 간다.
 */
export function AdminAlerts() {
  const alerts = useLoad(() => api<{ alerts: OpsAlert[] }>('/api/admin/alerts'), []);
  const list = alerts.data?.alerts ?? [];
  return (
    <Section title="운영 알림" aside={<span className="muted small">이메일·카카오톡으로도 보냅니다</span>}>
      <ErrorNote error={alerts.error} loads={[alerts]} />
      {alerts.data && list.length === 0 && <Empty>지금 확인할 일이 없습니다.</Empty>}
      {list.length > 0 && (
        <ul className="plain stack-sm">
          {list.map((a) => (
            <li key={a.key}>
              <Badge tone={a.level === 'urgent' ? 'bad' : 'warn'}>{a.level === 'urgent' ? '급함' : '대기'}</Badge>{' '}
              <a href={a.path}>{a.message}</a>
            </li>
          ))}
        </ul>
      )}
      <KakaoConnect base="/api/admin/kakao-alerts" unavailable="카카오톡 알림은 Retail 전용 카카오 PlayMCP 설정을 마친 뒤 켜집니다. 지금은 관리자 화면과 이메일로만 알립니다." />
    </Section>
  );
}
