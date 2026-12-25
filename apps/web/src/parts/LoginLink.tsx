import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AuthPanel } from '../pages/AuthPage';

/**
 * 공개 홈페이지의 로그인·회원가입 링크(o4o-management #45 8055624947). 누르면 같은 화면 위에 로그인 팝업을 띄운다.
 * - 본문은 /login 화면과 같은 AuthPanel(카카오·Google·이메일·회원가입·비밀번호 찾기).
 * - 주소는 그대로 /login·/signup 이라 새 탭·키보드 보조키로 열거나 dialog 를 못 쓰는 브라우저는 지금처럼 화면으로 간다.
 * - 휴대폰(639px 이하)에서는 화면 전체를 쓴다. 닫기·Esc 로 닫는다. 로그인 뒤에는 지금 화면을 다시 연다.
 */
export function LoginLink({ initial = 'signin', className, children }: { initial?: 'signin' | 'signup'; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const href = initial === 'signup' ? '/signup' : '/login';
  useEffect(() => {
    const d = ref.current;
    if (open && d && !d.open) d.showModal();
  }, [open]);
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || typeof HTMLDialogElement === 'undefined' || !('showModal' in HTMLDialogElement.prototype)) return;
    e.preventDefault();
    e.stopPropagation();
    setOpen(true);
  };
  const here = `${window.location.pathname}${window.location.search}`;
  return (
    <>
      <a className={className} href={href} onClick={onClick}>
        {children}
      </a>
      {open &&
        createPortal(
          <dialog ref={ref} className="auth-dialog" aria-label={initial === 'signup' ? '회원가입' : '로그인'} onClose={() => setOpen(false)}>
            <button type="button" className="auth-dialog-close" aria-label="닫기" onClick={() => ref.current?.close()}>
              ×
            </button>
            <AuthPanel initial={initial} popup next={here} />
          </dialog>,
          document.body,
        )}
    </>
  );
}
