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

/* ── 확인 대화상자(브라우저 기본 confirm 대신). 화면 글꼴·버튼 크기·키보드(Esc 취소)를 맞춘다 ── */
interface ConfirmRequest {
  message: string;
  confirmLabel: string;
  danger: boolean;
  resolve: (ok: boolean) => void;
}
let openConfirm: ((r: ConfirmRequest) => void) | null = null;

/** 확인을 받으면 true. 대화상자 자리(ConfirmHost)가 없으면 브라우저 기본 창으로 묻는다 */
export function confirmDialog(message: string, opts: { confirmLabel?: string; danger?: boolean } = {}): Promise<boolean> {
  if (!openConfirm) return Promise.resolve(window.confirm(message));
  return new Promise((resolve) => openConfirm!({ message, confirmLabel: opts.confirmLabel ?? '확인', danger: opts.danger ?? false, resolve }));
}

export function ConfirmHost() {
  const [req, setReq] = useState<ConfirmRequest | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    openConfirm = (r) => setReq((cur) => (cur ? (r.resolve(false), cur) : r));
    return () => {
      openConfirm = null;
    };
  }, []);
  useEffect(() => {
    const d = ref.current;
    if (req && d && !d.open) d.showModal?.();
  }, [req]);
  const close = (ok: boolean) => {
    req?.resolve(ok);
    ref.current?.close?.();
    setReq(null);
  };
  if (!req) return null;
  return (
    <dialog ref={ref} className="confirm-dialog" aria-labelledby="confirm-dialog-text" onCancel={(e) => (e.preventDefault(), close(false))}>
      <p id="confirm-dialog-text">{req.message}</p>
      <div className="row-actions">
        <button className="btn" onClick={() => close(false)}>
          취소
        </button>
        <button className={`btn ${req.danger ? 'btn-danger' : 'btn-primary'}`} autoFocus onClick={() => close(true)}>
          {req.confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
