import { Fragment, useMemo, useState, type ReactNode } from 'react';

/**
 * 목록 표(디자인 기준서 5장). 열 정의로 표를 그린다.
 *  - 정렬: `sort` 가 있는 열은 머리글을 눌러 오름·내림차순(aria-sort). 화면에 다 받은 목록에만 쓴다(서버가 나눠 주는 목록은 서버 순서 그대로).
 *  - 고르기: `select` 를 주면 맨 앞에 확인 칸, 하나라도 고르면 위에 일괄 작업 줄(`bulk`).
 *  - 펼치기: `expand(row)` 가 내용을 돌려주면 그 행 아래 한 줄을 더 그린다.
 *  - 휴대폰(767px 이하): 행마다 카드로 보인다. 첫 열이 제목, 나머지는 "머리글 값" 줄.
 */
export interface Column<T> {
  key: string;
  header: ReactNode;
  /** 카드 보기에서 값 앞에 붙는 이름. 생략하면 header 가 글자일 때 그대로 */
  label?: string;
  cell: (row: T) => ReactNode;
  sort?: (row: T) => string | number | null | undefined;
  num?: boolean;
  className?: string;
}

export interface Selection {
  selected: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
  /** 고르기 칸 이름(화면 읽기용): 행 → "○○ 고르기" */
  label: (key: string) => string;
}

type Dir = 'asc' | 'desc';

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  caption,
  empty,
  defaultSort,
  select,
  bulk,
  expand,
  rowClassName,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  /** 표 이름(화면 읽기용, 화면에는 숨김) */
  caption: string;
  /** 행이 없을 때 그릴 것(보통 <Empty>) */
  empty?: ReactNode;
  defaultSort?: { key: string; dir: Dir };
  select?: Selection;
  bulk?: ReactNode;
  expand?: (row: T) => ReactNode | null;
  rowClassName?: (row: T) => string | undefined;
}) {
  const [sort, setSort] = useState(defaultSort ?? null);
  const sorted = useMemo(() => {
    const col = sort && columns.find((c) => c.key === sort.key);
    if (!col?.sort) return rows;
    const get = col.sort;
    const factor = sort!.dir === 'asc' ? 1 : -1;
    return rows
      .map((row, i) => ({ row, i, v: get(row) }))
      .sort((a, b) => {
        // 빈 값은 방향과 상관없이 뒤로, 같으면 원래 순서
        if (a.v == null || a.v === '') return b.v == null || b.v === '' ? a.i - b.i : 1;
        if (b.v == null || b.v === '') return -1;
        const c = typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : String(a.v).localeCompare(String(b.v), 'ko');
        return c === 0 ? a.i - b.i : c * factor;
      })
      .map((x) => x.row);
  }, [rows, columns, sort]);

  if (rows.length === 0) return <>{empty ?? null}</>;

  const keys = sorted.map(rowKey);
  const allPicked = !!select && keys.length > 0 && keys.every((k) => select.selected.has(k));
  const span = columns.length + (select ? 1 : 0);
  const labelOf = (c: Column<T>) => c.label ?? (typeof c.header === 'string' ? c.header : '');
  const toggle = (k: string, on: boolean) => {
    if (!select) return;
    const next = new Set(select.selected);
    if (on) next.add(k);
    else next.delete(k);
    select.onChange(next);
  };

  return (
    <div className="data-table">
      {select && select.selected.size > 0 && (
        <div className="bulk-bar" role="region" aria-label="고른 항목 작업">
          <strong>{select.selected.size}개 고름</strong>
          {bulk}
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => select.onChange(new Set())}>
            고르기 풀기
          </button>
        </div>
      )}
      <table className="table table-cards" data-dt="">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {select && (
              <th className="pick">
                <label>
                  <input
                    type="checkbox"
                    checked={allPicked}
                    aria-label="모두 고르기"
                    onChange={(e) => select.onChange(e.target.checked ? new Set([...select.selected, ...keys]) : new Set([...select.selected].filter((k) => !keys.includes(k))))}
                  />
                  <span className="pick-all-text" aria-hidden="true">모두 고르기</span>
                </label>
              </th>
            )}
            {columns.map((c) => {
              const on = sort?.key === c.key;
              const cls = [c.num ? 'num' : '', c.className ?? ''].join(' ').trim() || undefined;
              if (!c.sort) return <th key={c.key} className={cls}>{c.header}</th>;
              return (
                <th key={c.key} className={cls} aria-sort={on ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                  <button
                    type="button"
                    className="th-sort"
                    onClick={() => setSort(on && sort!.dir === 'asc' ? { key: c.key, dir: 'desc' } : { key: c.key, dir: 'asc' })}
                  >
                    {c.header}
                    <span className="th-sort-mark" aria-hidden="true">
                      {on ? (sort!.dir === 'asc' ? '▲' : '▼') : '↕'}
                    </span>
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row, i) => {
            const k = keys[i]!;
            const more = expand?.(row);
            return (
              <Fragment key={k}>
                <tr className={[rowClassName?.(row), select?.selected.has(k) ? 'is-picked' : ''].filter(Boolean).join(' ') || undefined}>
                  {select && (
                    <td className="pick">
                      <input type="checkbox" checked={select.selected.has(k)} aria-label={select.label(k)} onChange={(e) => toggle(k, e.target.checked)} />
                    </td>
                  )}
                  {columns.map((c) => (
                    <td key={c.key} className={[c.num ? 'num' : '', c.className ?? ''].join(' ').trim() || undefined} data-label={labelOf(c) || undefined}>
                      {c.cell(row)}
                    </td>
                  ))}
                </tr>
                {more != null && more !== false && (
                  <tr className="info-row">
                    <td colSpan={span}>{more}</td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
