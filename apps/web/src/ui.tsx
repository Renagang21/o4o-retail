import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiFailure } from './api';

/** 목록 조회 상태를 한 곳에서 관리한다. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const run = useCallback(load, deps);
  // 거르기 조건을 빨리 바꾸면 늦게 온 이전 응답이 새 결과를 덮지 않도록 마지막 요청 결과만 쓴다
  const seq = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++seq.current;
    setLoading(true);
    try {
      const v = await run();
      if (mine !== seq.current) return;
      setData(v);
      setError(null);
    } catch (e) {
      if (mine === seq.current) setError(e);
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [run]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, error, loading, reload };
}

/** 저장 버튼 등 동작의 진행·오류 상태 */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // 화면이 다시 그려지기 전 두 번 누른 경우에도 한 번만 실행한다(중복 전송 방지)
  const running = useRef(false);
  const run = useCallback(async (fn: () => Promise<unknown>) => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(e);
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { busy, error, run, clear: () => setError(null) };
}

/** 화면 자료 불러오기(useLoad) 결과: 처음 불러오는 중 표시와 실패 시 다시 시도 */
export interface LoadState {
  data: unknown;
  error: unknown;
  loading: boolean;
  reload: () => Promise<void>;
}

/**
 * 오류 안내. loads 를 주면 처음 불러오는 동안 ‘불러오는 중…’을 보이고,
 * 불러오기 실패일 때 ‘다시 시도’ 버튼을 붙인다(저장 등 동작 실패에는 붙이지 않는다).
 */
export function ErrorNote({ error, loads = [] }: { error: unknown; loads?: LoadState[] }) {
  const failed = loads.filter((l) => l.error);
  const firstLoading = loads.some((l) => l.loading && l.data === null && !l.error);
  if (!error) return firstLoading ? <p className="muted small" role="status">불러오는 중…</p> : null;
  const e = error instanceof ApiFailure ? error : null;
  const fromLoad = failed.some((l) => l.error === error);
  const busy = failed.some((l) => l.loading);
  return (
    <div className="note note-error" role="alert">
      <strong>{e?.message ?? (error instanceof Error ? error.message : '오류가 발생했습니다.')}</strong>
      {e?.nextAction && <span>{e.nextAction}</span>}
      {fromLoad && (
        <span>
          <button className="btn btn-sm" disabled={busy} onClick={() => void Promise.all(failed.map((l) => l.reload()))}>
            {busy ? '다시 불러오는 중…' : '다시 시도'}
          </button>
        </span>
      )}
    </div>
  );
}

export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      <header className="card-head">
        <h2>{title}</h2>
        {aside}
      </header>
      {children}
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

export function Badge({ tone = 'neutral', children }: { tone?: 'neutral' | 'ok' | 'warn' | 'bad'; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export const formatWon = (n: number | null | undefined) => (n == null ? '—' : `${n.toLocaleString('ko-KR')}원`);
export const formatDate = (s: string) => new Date(s).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' });

/* ── 확인·입력 대화상자(브라우저 기본 confirm·prompt·alert 대신). 화면 글꼴·버튼 크기·키보드(Esc 취소)를 맞춘다 ── */
interface DialogInput {
  label: string;
  required: boolean;
  minLength: number;
  maxLength: number;
  multiline: boolean;
  placeholder?: string;
}
interface DialogRequest {
  message: string;
  confirmLabel: string;
  danger: boolean;
  input?: DialogInput;
  /** 알리기만 함(취소 버튼 없음) */
  notice?: boolean;
  /** 확인이면 입력값(입력칸 없으면 ''), 취소면 null */
  resolve: (value: string | null) => void;
}
let openDialog: ((r: DialogRequest) => void) | null = null;

/** 확인을 받으면 true. 대화상자 자리(ConfirmHost)가 없으면 브라우저 기본 창으로 묻는다 */
export function confirmDialog(message: string, opts: { confirmLabel?: string; danger?: boolean } = {}): Promise<boolean> {
  if (!openDialog) return Promise.resolve(window.confirm(message));
  return new Promise((resolve) =>
    openDialog!({ message, confirmLabel: opts.confirmLabel ?? '확인', danger: opts.danger ?? false, resolve: (v) => resolve(v !== null) }),
  );
}

/**
 * 사유 등 글을 받아야 하는 확인. 확인하면 다듬은 글, 취소하면 null.
 * required 이면 minLength(기본 2)자 이상이어야 확인 버튼이 눌린다.
 */
export function promptDialog(
  message: string,
  opts: { label: string; confirmLabel?: string; danger?: boolean; required?: boolean; minLength?: number; maxLength?: number; multiline?: boolean; placeholder?: string },
): Promise<string | null> {
  const required = opts.required ?? false;
  const input: DialogInput = {
    label: opts.label,
    required,
    minLength: required ? (opts.minLength ?? 2) : 0,
    maxLength: opts.maxLength ?? 500,
    multiline: opts.multiline ?? false,
    placeholder: opts.placeholder,
  };
  if (!openDialog) {
    const v = window.prompt(`${message}\n${opts.label}`);
    return Promise.resolve(v === null ? null : v.trim());
  }
  return new Promise((resolve) => openDialog!({ message, confirmLabel: opts.confirmLabel ?? '확인', danger: opts.danger ?? false, input, resolve }));
}

/** 알리기만 하는 대화상자(확인 버튼 하나) */
export function noticeDialog(message: string): Promise<void> {
  if (!openDialog) {
    window.alert(message);
    return Promise.resolve();
  }
  return new Promise((resolve) => openDialog!({ message, confirmLabel: '확인', danger: false, notice: true, resolve: () => resolve() }));
}

export function ConfirmHost() {
  const [req, setReq] = useState<DialogRequest | null>(null);
  const [value, setValue] = useState('');
  const ref = useRef<HTMLDialogElement>(null);
  /** 대화상자를 열기 전 포커스가 있던 곳. 닫으면 그리로 돌려보낸다 */
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    openDialog = (r) =>
      setReq((cur) => {
        if (cur) {
          r.resolve(null);
          return cur;
        }
        opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setValue('');
        return r;
      });
    return () => {
      openDialog = null;
    };
  }, []);
  useEffect(() => {
    const d = ref.current;
    if (req && d && !d.open) d.showModal?.();
  }, [req]);
  const close = (ok: boolean) => {
    req?.resolve(ok ? value.trim() : null);
    ref.current?.close?.();
    setReq(null);
    const back = opener.current;
    opener.current = null;
    if (back?.isConnected) back.focus();
  };
  if (!req) return null;
  const inp = req.input;
  const tooShort = !!inp && inp.required && value.trim().length < inp.minLength;
  const notice = !!req.notice;
  return (
    <dialog ref={ref} className="confirm-dialog" aria-labelledby="confirm-dialog-text" onCancel={(e) => (e.preventDefault(), close(false))}>
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          if (!tooShort) close(true);
        }}
      >
        <p id="confirm-dialog-text">{req.message}</p>
        {inp && (
          <label className="field">
            {inp.label}
            {inp.required ? '' : ' (선택)'}
            {inp.multiline ? (
              <textarea autoFocus rows={3} value={value} maxLength={inp.maxLength} placeholder={inp.placeholder} onChange={(e) => setValue(e.target.value)} />
            ) : (
              <input autoFocus value={value} maxLength={inp.maxLength} placeholder={inp.placeholder} onChange={(e) => setValue(e.target.value)} />
            )}
            {inp.required && <small className="muted">{inp.minLength}자 이상 적어 주세요.</small>}
          </label>
        )}
        <div className="row-actions">
          {!notice && (
            <button type="button" className="btn" onClick={() => close(false)}>
              취소
            </button>
          )}
          <button type="submit" className={`btn ${req.danger ? 'btn-danger' : 'btn-primary'}`} autoFocus={!inp} disabled={tooShort}>
            {req.confirmLabel}
          </button>
        </div>
      </form>
    </dialog>
  );
}

/* 목록 표·입력칸·목록 조건(디자인 기준서 5장) */
export { DataTable, type Column, type Selection } from './parts/DataTable';
export { Field } from './parts/Field';
export { useListQuery } from './parts/listQuery';
export { ListWorkspace, RowMenu, Pagination, usePage, useListSelection, listState, PAGE_SIZE, type RowAction } from './parts/ListWorkspace';
