import { createContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Dropdown } from '../shell/TopBar';
import { ApiFailure } from '../api';
import { confirmDialog } from '../ui';

/*
 * O4O 표준 목록 화면(디자인 기준서 5장 '표준 목록'). 모든 업무 목록이 이 틀 하나를 쓴다.
 *
 *   제목                        [상단 업무 버튼]
 *   검색·필터(role=search, 조건은 주소에)
 *   선택 항목 작업 줄 — 고른 것이 있을 때만
 *   표(DataTable, 마지막 열 = 행 업무 메뉴 ⋯)
 *   페이지 이동 — 쪽이 둘 이상일 때만
 *
 * 상태: 처음 불러오는 중 / 불러오기 실패(다시 시도) / 빈 목록(첫 등록 버튼) / 검색 결과 없음 을 구분한다.
 * 실제 업무가 없는 고르기 칸·상태 버튼·삭제 버튼은 만들지 않는다(쓰는 화면만 selection·menu 를 준다).
 */

// 작업 목록 안에서만 자동 선택을 제공한다. 미리보기·편집표는 그대로 둔다.
export const InList = createContext(false);

export interface ListError {
  error: unknown;
  onRetry?: () => void;
}

export function ListWorkspace({
  title,
  level = 2,
  actions,
  filters,
  selection,
  loading,
  error,
  isEmpty,
  filterActive,
  emptyMessage,
  emptyAction,
  noResultsMessage = '조건에 맞는 항목이 없습니다.',
  aside,
  pagination,
  children,
}: {
  /** 목록 제목. 화면 제목(h1)이 따로 있으면 그 아래 목록 제목(h2) */
  title?: string;
  level?: 1 | 2 | 3;
  /** 제목 오른쪽 업무 버튼(새로 만들기·내려받기). 하나를 원칙으로 */
  actions?: ReactNode;
  filters?: ReactNode;
  /** 검색·필터 영역 이름(화면 읽기용) */
  selection?: { count: number; actions: ReactNode; onClear: () => void };
  /** 처음 불러오는 중(자료가 아직 없음) */
  loading?: boolean;
  error?: ListError | null;
  isEmpty?: boolean;
  /** 검색·필터가 걸려 있음: 빈 결과를 '검색 결과 없음'으로 보인다 */
  filterActive?: boolean;
  emptyMessage?: ReactNode;
  /** 빈 목록일 때 가운데 첫 등록 버튼(상단 버튼과 같은 동작) */
  emptyAction?: ReactNode;
  noResultsMessage?: ReactNode;
  /** 제목 줄 오른쪽 작은 글(건수 등) */
  aside?: ReactNode;
  pagination?: ReactNode;
  children?: ReactNode;
}) {
  const H = `h${level}` as 'h1' | 'h2' | 'h3';
  let body: ReactNode;
  if (error?.error) body = <ListErrorNote {...error} />;
  else if (loading) body = <p className="muted small" role="status">불러오는 중…</p>;
  // 빈 목록이어도 children 은 그린다(표는 행이 없으면 스스로 그리지 않고, 표 위에 연 글쓰기 양식 등은 남아야 한다)
  else if (isEmpty && filterActive)
    body = (
      <>
        <p className="empty">{noResultsMessage}</p>
        {children}
      </>
    );
  else if (isEmpty)
    body = (
      <>
        <div className="list-empty">
          <p className="empty">{emptyMessage ?? '아직 항목이 없습니다.'}</p>
          {emptyAction}
        </div>
        {children}
      </>
    );
  else body = children;
  return (
    <section className="card list-ws">
      {(title || actions || aside) && (
        <header className="card-head list-ws-head">
          {title && <H>{title}</H>}
          {aside && <span className="muted small">{aside}</span>}
          {actions && <div className="list-ws-actions">{actions}</div>}
        </header>
      )}
      {filters && (
        <div className="list-ws-filters" role="search" aria-label={`${typeof title === 'string' ? title : '목록'} 조건`}>
          {filters}
        </div>
      )}
      {selection && selection.count > 0 && !error?.error && (
        <div className="bulk-bar" role="region" aria-label="고른 항목 작업">
          <strong>{selection.count}개 고름</strong>
          {selection.actions}
          <button type="button" className="btn btn-sm btn-ghost" onClick={selection.onClear}>
            고르기 풀기
          </button>
        </div>
      )}
      <InList.Provider value={!selection}>{body}</InList.Provider>
      {!error?.error && !loading && !isEmpty && pagination}
    </section>
  );
}

function ListErrorNote({ error, onRetry }: ListError) {
  const e = error instanceof ApiFailure ? error : null;
  const [busy, setBusy] = useState(false);
  return (
    <div className="note note-error" role="alert">
      <strong>{e?.message ?? (error instanceof Error ? error.message : '목록을 불러오지 못했습니다.')}</strong>
      {e?.nextAction && <span>{e.nextAction}</span>}
      {onRetry && (
        <span>
          <button
            type="button"
            className="btn btn-sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onRetry();
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? '다시 불러오는 중…' : '다시 시도'}
          </button>
        </span>
      )}
    </div>
  );
}

/** useLoad 결과를 목록 상태로: 처음 불러오는 중·실패(다시 시도) */
export function listState(load: { data: unknown; error: unknown; loading: boolean; reload: () => Promise<void> }) {
  return {
    loading: load.loading && load.data === null && !load.error,
    error: load.error ? { error: load.error, onRetry: () => void load.reload() } : null,
  };
}

// ── 행 업무 메뉴 ──

export interface RowAction {
  label: string;
  onClick: () => unknown;
  /** 되돌릴 수 없는 일: 빨간 글자 + 확인창(confirm 문구 필수) */
  danger?: boolean;
  /** 주면 실행 전에 confirmDialog 로 묻는다 */
  confirm?: string;
  /** 권한·상태로 지금 못 하는 일은 감춘다(눌러도 안 되는 버튼을 두지 않음) */
  hidden?: boolean;
}

/**
 * 행 마지막 칸의 업무 메뉴(⋯). 상단 메뉴와 같은 펼침 메뉴(Dropdown: ↑↓·Home·End·Esc)를 쓴다.
 * inline 을 주면 그 하나만 버튼으로 밖에 둔다(행에서 가장 자주 하는 일, 최대 1개).
 */
export function RowMenu({ name, actions, inline }: { name: string; actions: RowAction[]; inline?: RowAction }) {
  const shown = actions.filter((a) => !a.hidden);
  const run = async (a: RowAction) => {
    if (a.confirm && !(await confirmDialog(a.confirm, { danger: a.danger, confirmLabel: a.label }))) return;
    await a.onClick();
  };
  if (!shown.length && (!inline || inline.hidden)) return null;
  return (
    <div className="row-menu">
      {inline && !inline.hidden && (
        <button type="button" className={`btn btn-sm${inline.danger ? ' btn-danger' : ''}`} aria-label={`${name} ${inline.label}`} onClick={() => void run(inline)}>
          {inline.label}
        </button>
      )}
      {shown.length > 0 && (
        <Dropdown className="row-menu-dd" title={`${name} 업무`} label={<span aria-hidden="true">⋯</span>}>
          {shown.map((a) => (
            <button key={a.label} type="button" role="menuitem" className={`dd-item${a.danger ? ' dd-item-danger' : ''}`} onClick={() => void run(a)}>
              <span className="dd-item-label">{a.label}</span>
            </button>
          ))}
        </Dropdown>
      )}
    </div>
  );
}

// ── 페이지 이동 ──

export const PAGE_SIZE = 20;

/**
 * 화면에 받은 목록을 쪽으로 나눈다. scope(검색·필터·탭 등)가 바뀌면 1쪽으로 돌아간다.
 * 서버가 나눠 주는 목록은 Pagination 에 total·page 를 직접 넘긴다.
 */
export function usePage<T>(rows: readonly T[] | null | undefined, scope: unknown = '', size = PAGE_SIZE) {
  const key = JSON.stringify(scope);
  const [state, setState] = useState({ key, page: 1 });
  const page = state.key === key ? state.page : 1;
  const total = rows?.length ?? 0;
  const pages = Math.max(1, Math.ceil(total / size));
  const cur = Math.min(page, pages);
  const slice = useMemo(() => (rows ?? []).slice((cur - 1) * size, cur * size), [rows, cur, size]);
  return {
    rows: slice,
    pagination: <Pagination page={cur} total={total} size={size} onChange={(p) => setState({ key, page: p })} />,
  };
}

export function Pagination({ page, total, size = PAGE_SIZE, onChange }: { page: number; total: number; size?: number; onChange: (page: number) => void }) {
  const pages = Math.ceil(total / size);
  if (pages <= 1) return null;
  const from = (page - 1) * size + 1;
  const to = Math.min(total, page * size);
  // 앞뒤 2쪽 + 처음·끝
  const nums = [...new Set([1, page - 2, page - 1, page, page + 1, page + 2, pages])].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
  return (
    <nav className="pager" aria-label="쪽 이동">
      <span className="muted small">
        {total.toLocaleString('ko-KR')}건 중 {from}–{to}
      </span>
      <button type="button" className="btn btn-sm" aria-label="이전 쪽" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        이전
      </button>
      {nums.map((n, i) => (
        <span key={n} className="pager-nums">
          {i > 0 && n - nums[i - 1]! > 1 && <span className="muted" aria-hidden="true">…</span>}
          <button type="button" className={`btn btn-sm${n === page ? ' btn-primary' : ''}`} aria-current={n === page ? 'page' : undefined} aria-label={`${n}쪽`} onClick={() => onChange(n)}>
            {n}
          </button>
        </span>
      ))}
      <button type="button" className="btn btn-sm" aria-label="다음 쪽" disabled={page >= pages} onClick={() => onChange(page + 1)}>
        다음
      </button>
    </nav>
  );
}

// ── 고르기 ──

/**
 * 고른 행. scope(사업체·탭·검색 조건)가 바뀌면 같은 렌더에서 비운다.
 * 목록을 다시 받은 뒤 retain(보이는 키) 로 화면에 없는 키를 뺀다.
 */
export function useListSelection(scope: unknown = '') {
  const key = JSON.stringify(scope);
  const [state, setState] = useState<{ key: string; set: Set<string> }>({ key, set: new Set() });
  const selected = state.key === key ? state.set : EMPTY;
  const last = useRef(key);
  useEffect(() => {
    if (last.current !== key) {
      last.current = key;
      setState({ key, set: new Set() });
    }
  }, [key]);
  return {
    selected,
    count: selected.size,
    onChange: (next: Set<string>) => setState({ key, set: next }),
    clear: () => setState({ key, set: new Set() }),
    retain: (visible: Iterable<string>) => {
      const keep = new Set(visible);
      setState((s) => ({ key, set: new Set([...(s.key === key ? s.set : EMPTY)].filter((k) => keep.has(k))) }));
    },
  };
}
const EMPTY: ReadonlySet<string> = new Set();
