import { useEffect, useState } from 'react';
import { api, type MembershipView } from '../api';
import { Badge, formatDate, useLoad } from '../ui';
import { goWork, type WorkTarget } from '../parts/workTarget';

interface NotificationList {
  unread: number;
  items: { id: string; kind: string; message: string; targetType: string | null; targetId: string | null; createdAt: string; unread: boolean }[];
}

/**
 * 알림이 가리키는 기록을 그 목록에서 바로 연다. 상세를 여는 화면(발주)만 기록 id 를 넘기고,
 * 나머지는 목록까지 연다. 상태와 상관없이 찾도록 거르기는 '전체'로 연다.
 */
export const targetFor = (tab: string, targetType: string | null, targetId: string | null): WorkTarget => {
  if (targetType === 'order' && targetId) {
    if (tab === 'orders') return { item: tab, query: { 'orders.status': '', 'orders.open': targetId } };
    if (tab === 'supplier-orders') return { item: tab, query: { 'sorders.status': '', 'sorders.open': targetId } };
  }
  return { item: tab };
};

/** 알림이 가리키는 탭 (권한 없는 탭이면 작업공간이 첫 탭을 보인다) */
export const tabFor = (kind: string, orgKind: MembershipView['kind'], targetType?: string | null) => {
  if (kind === 'message.received') return 'customer-messages';
  if (kind === 'consult.requested') return 'channel-calls';
  if (kind.startsWith('billing.')) return 'billing';
  if (kind === 'contract.termination') return 'contract';
  if (kind === 'supply.proposed') return 'coop-proposals';
  if (kind === 'supply.decided') return 'supply-proposals';
  // 마감 임박: 캠페인 마감은 캠페인 화면으로(상품 런칭 마감은 아래)
  if (kind === 'deadline.soon' && targetType === 'campaign') return 'campaigns';
  if (kind.startsWith('order.')) return orgKind === 'supplier' ? 'supplier-orders' : 'orders';
  if (kind.startsWith('recruitment.')) return orgKind === 'supplier' ? 'supplier-recruitments' : 'recruitments';
  if (kind === 'member.pending') return 'members';
  if (kind.startsWith('campaign.')) return 'campaigns';
  if (kind === 'cooperative.applied') return 'coop-members';
  if (kind === 'deadline.soon') return orgKind === 'supplier' ? 'supplier-launches' : 'launches';
  if (kind.startsWith('cooperative.')) return 'coops';
  if (kind === 'org.owner_changed') return 'members';
  if (kind.startsWith('funding.')) return orgKind === 'supplier' ? 'supplier-launches' : 'launches';
  if (kind === 'product.reviewed') return orgKind === 'supplier' ? 'supplier-products' : 'products';
  if (kind === 'review.needs_changes') return null; // 답은 My Home '운영자 보완 요청'에서
  return null;
};

/** 작업공간 머리의 알림 (사업체별, 1분마다 새로 고침) */
export function Notifications({ m }: { m: MembershipView }) {
  const list = useLoad(() => api<NotificationList>('/api/org/notifications', { org: m.orgId }), [m.orgId]);
  const [open, setOpen] = useState(false);
  const { reload } = list;
  useEffect(() => {
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') void reload();
    }, 60_000);
    return () => window.clearInterval(t);
  }, [reload]);
  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && list.data?.unread) {
      // 화면에 보인 가장 최근 알림까지만 읽음으로(목록을 받은 뒤 온 알림은 다음에 보이게)
      const upTo = list.data.items[0]?.createdAt;
      await api('/api/org/notifications/seen', { method: 'POST', org: m.orgId, body: upTo ? { upTo } : {} }).catch(() => undefined);
    }
    if (!next) void list.reload();
  };
  const unread = list.data?.unread ?? 0;
  return (
    <div className="notif">
      <button className="btn btn-sm" onClick={toggle} aria-expanded={open} aria-label={`알림 ${unread}건 안 읽음`}>
        알림 {unread > 0 && <Badge tone="warn">{unread}</Badge>}
      </button>
      {open && (
        <div className="notif-panel" role="dialog" aria-label="알림">
          {list.error != null && (
            <p className="note note-error small" role="alert">
              알림을 불러오지 못했습니다.{' '}
              <button className="link" onClick={() => void list.reload()}>
                다시 시도
              </button>
            </p>
          )}
          {list.data?.items.length === 0 && <p className="muted small">알림이 없습니다.</p>}
          <ul className="plain">
            {list.data?.items.map((n) => (
              <li key={n.id}>
                <button
                  className={n.unread ? 'is-unread' : ''}
                  onClick={() => {
                    const tab = tabFor(n.kind, m.kind, n.targetType);
                    if (tab) goWork(targetFor(tab, n.targetType, n.targetId));
                    setOpen(false);
                    void list.reload();
                  }}
                >
                  <span>{n.message}</span>
                  <span className="muted small">{formatDate(n.createdAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
