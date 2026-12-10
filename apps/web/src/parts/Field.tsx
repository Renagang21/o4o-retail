import { cloneElement, useId, type ReactElement, type ReactNode } from 'react';

/**
 * 입력칸 한 줄(디자인 기준서 5장): 이름 · 입력 · 도움말 · 오류.
 * 입력 요소에 id·aria-describedby·aria-invalid 를 붙여 화면 읽기 프로그램이 도움말과 오류를 함께 읽게 한다.
 * 오류는 칸 바로 아래에 보인다. 자식은 input·select·textarea 하나.
 */
type Control = ReactElement<{ id?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean; required?: boolean }>;

export function Field({ label, hint, error, required, children }: { label: ReactNode; hint?: ReactNode; error?: string | null; required?: boolean; children: Control }) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [children.props['aria-describedby'], hintId, errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={`form-field${error ? ' has-error' : ''}`}>
      <label htmlFor={id}>
        {label}
        {required && (
          <span className="req" aria-hidden="true">
            {' '}*
          </span>
        )}
      </label>
      {cloneElement(children, { id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined, required: required ?? children.props.required })}
      {hint && (
        <p id={hintId} className="field-hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
