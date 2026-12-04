/**
 * 이메일 · 비밀번호 규칙 — 화면 안내용 사본.
 *
 * 출처: o4o-약국 `packages/auth-utils/src/emailCredential.ts` @ 0471cc5f
 * (normalizeLoginEmail · isLoginEmailShapeValid · passwordUtf8ByteLength · checkPasswordPolicy · 안내 문구).
 * 판정 정본은 o4o-약국 API 서버다. 여기 규칙은 제출 전에 미리 알려 주는 용도이며, 서버 거절 문구를 그대로 보여 준다.
 * 규칙: 8자 이상 · UTF-8 72바이트 이하 · 영문자 · 숫자 · 특수기호 각각 1개 이상.
 */

export function normalizeLoginEmail(input: string | null | undefined): string {
  return (input ?? '').trim().toLowerCase();
}

export function isLoginEmailShapeValid(input: string | null | undefined): boolean {
  const email = normalizeLoginEmail(input);
  if (email.length === 0 || email.length > 255) return false;
  if (/\s/.test(email)) return false;
  const at = email.indexOf('@');
  if (at <= 0 || at !== email.lastIndexOf('@')) return false;
  const domain = email.slice(at + 1);
  if (domain.length < 3 || !domain.includes('.')) return false;
  if (domain.startsWith('.') || domain.endsWith('.') || domain.includes('..')) return false;
  return true;
}

export type PasswordViolation = 'too_short' | 'too_long' | 'no_letter' | 'no_digit' | 'no_symbol';

/** UTF-8 바이트 수 — 서버(bcrypt 입력 한계 72바이트)와 같은 값을 낸다. */
export function passwordUtf8ByteLength(password: string | null | undefined): number {
  const value = password ?? '';
  let bytes = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < value.length) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i++;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

export function checkPasswordPolicy(password: string | null | undefined): PasswordViolation[] {
  const value = password ?? '';
  const violations: PasswordViolation[] = [];
  if (value.length < 8) violations.push('too_short');
  if (passwordUtf8ByteLength(value) > 72) violations.push('too_long');
  if (!/[A-Za-z]/.test(value)) violations.push('no_letter');
  if (!/\d/.test(value)) violations.push('no_digit');
  if (!/[\p{P}\p{S}]/u.test(value)) violations.push('no_symbol');
  return violations;
}

export const PASSWORD_POLICY_MESSAGES: Readonly<Record<PasswordViolation, string>> = {
  too_short: '8자 이상이어야 합니다.',
  too_long: '72바이트 이하여야 합니다(영문·숫자·기호 72자, 한글 24자).',
  no_letter: '영문자를 1개 이상 포함해야 합니다.',
  no_digit: '숫자를 1개 이상 포함해야 합니다.',
  no_symbol: '특수기호를 1개 이상 포함해야 합니다.',
};

export const PASSWORD_POLICY_HINT =
  '8자 이상 · 영문자 · 숫자 · 특수기호를 각각 1개 이상 포함 · 72바이트 이하(한글 24자)';
