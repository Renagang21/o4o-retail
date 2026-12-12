import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

/**
 * 상세 서랍(IR 6-3): 목록의 행을 누르면 오른쪽에서 열린다. 휴대폰(767px 이하)에서는 전체 화면.
 * - 기본 <dialog> 를 써서 뒤 화면을 막고, Esc·닫기로 닫으면 연 단추로 포커스를 돌려보낸다.
 * - tabs 를 주면 위에 탭(요약 · 관련 자료 · 처리 이력 등), footer 는 아래쪽 처리 단추.
 */
export interface DrawerTab {
  id: string;
  label: string;
  content: ReactNode;
}

export function DetailDrawer({
  title,
  subtitle,
  tabs,
  children,
  footer,
  onClose,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  tabs?: DrawerTab[];
  children?: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const [tab, setTab] = useState(tabs?.[0]?.id ?? '');
  useEffect(() => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const d = ref.current;
    if (d && !d.open) d.showModal?.();
    return () => {
      const back = opener.current;
      if (back?.isConnected) back.focus();
    };
  }, []);
  const current = tabs?.find((t) => t.id === tab) ?? tabs?.[0];
  return (
    <dialog ref={ref} className="detail-drawer" aria-labelledby={titleId} onCancel={(e) => (e.preventDefault(), onClose())}>
      <div className="detail-drawer-head">
        <div>
          <h2 id={titleId}>{title}</h2>
          {subtitle && <div className="muted small">{subtitle}</div>}
        </div>
        <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} aria-label="닫기">
          닫기
        </button>
      </div>
      {tabs && tabs.length > 1 && (
        <div className="tabs tabs-sm detail-drawer-tabs" role="tablist" aria-label="상세 보기">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`${titleId}-tab-${t.id}`}
              aria-selected={t.id === current?.id}
              aria-controls={`${titleId}-panel`}
              className={t.id === current?.id ? 'is-active' : undefined}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}
      <div className="detail-drawer-body" id={`${titleId}-panel`} role={tabs && tabs.length > 1 ? 'tabpanel' : undefined} aria-labelledby={tabs && tabs.length > 1 ? `${titleId}-tab-${current?.id}` : undefined}>
        {current ? current.content : children}
      </div>
      {footer && <div className="detail-drawer-foot row-actions">{footer}</div>}
    </dialog>
  );
}
