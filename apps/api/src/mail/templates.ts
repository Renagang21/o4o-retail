import { FONT_STACK, TOKENS as T } from '../design/tokens.js';
import type { MailMessage } from './mailer.js';
import { serviceName } from '../service-name.js';

/*
 * 메일 문안. 본문의 사용자 입력(이름·사업체명·알림 문구)은 HTML 로 이스케이프한다.
 * 링크는 서버가 만든 주소만 넣는다.
 */
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** 제목에 줄바꿈이 들어가지 않게 한다 */
const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').trim().slice(0, 150);

/** 메일 프로그램은 CSS 변수를 못 읽어 토큰 값을 직접 넣는다(값은 웹 토큰과 같음, 기준서 RETAIL-DESIGN-SYSTEM-V1) */
function layout(title: string, paragraphs: string[], action?: { label: string; url: string }, footer?: string) {
  const html = `<!doctype html><html lang="ko"><body style="margin:0;padding:24px;background:${T.bg};font-family:${FONT_STACK.replace(/'/g, '')};color:${T.text}">
<div style="max-width:560px;margin:0 auto;background:${T.surface};border:1px solid ${T.line};border-radius:10px;padding:24px">
<div style="font-weight:700;font-size:18px;margin-bottom:16px;color:${T.accent}">${esc(serviceName())}</div>
<h1 style="font-size:18px;margin:0 0 12px">${esc(title)}</h1>
${paragraphs.map((p) => `<p style="line-height:1.6;margin:0 0 12px">${esc(p)}</p>`).join('\n')}
${action ? `<p style="margin:20px 0"><a href="${esc(action.url)}" style="display:inline-block;background:${T.accent};color:${T['accent-ink']};text-decoration:none;padding:10px 18px;border-radius:6px">${esc(action.label)}</a></p><p style="font-size:12px;color:${T.muted};word-break:break-all">버튼이 열리지 않으면 이 주소를 복사해 여세요: ${esc(action.url)}</p>` : ''}
<p style="font-size:12px;color:${T.muted};margin-top:24px">${esc(footer ?? `이 메일은 발신 전용입니다. 문의는 ${serviceName()} 의 My Home → 문의·개선 요청 화면을 이용해 주세요.`)}</p>
</div></body></html>`;
  const text = [title, '', ...paragraphs, ...(action ? ['', `${action.label}: ${action.url}`] : []), '', footer ?? '이 메일은 발신 전용입니다.'].join('\n');
  return { html, text };
}

export function verifyEmailMail(to: string, name: string, url: string): MailMessage {
  return {
    to,
    subject: `[${serviceName()}] 이메일 주소를 확인해 주세요`,
    ...layout(
      '이메일 주소 확인',
      [`${name} 님, ${serviceName()} 가입을 환영합니다.`, '아래 버튼을 눌러 이 이메일 주소가 본인 것임을 확인해 주세요. 링크는 1시간 동안 쓸 수 있습니다.'],
      { label: '이메일 확인하기', url },
      '본인이 가입하지 않았다면 이 메일을 무시하세요.',
    ),
  };
}

export function resetPasswordMail(to: string, name: string, url: string): MailMessage {
  return {
    to,
    subject: `[${serviceName()}] 비밀번호 재설정 안내`,
    ...layout(
      '비밀번호 재설정',
      [`${name} 님, 비밀번호 재설정을 요청하셨습니다.`, '아래 버튼을 눌러 새 비밀번호를 정하세요. 링크는 1시간 동안 한 번만 쓸 수 있습니다.'],
      { label: '새 비밀번호 정하기', url },
      '본인이 요청하지 않았다면 이 메일을 무시하세요. 비밀번호는 바뀌지 않습니다.',
    ),
  };
}

export function inviteMail(to: string, orgName: string, roleLabel: string, url: string): MailMessage {
  return {
    to,
    subject: oneLine(`[${serviceName()}] ${orgName}에서 초대했습니다`),
    ...layout(
      '사업체 초대',
      [`${orgName}에서 ${roleLabel}(으)로 초대했습니다.`, '이 이메일 주소로 가입하거나 로그인한 뒤 아래 버튼을 누르면 초대를 받을 수 있습니다. 경영자가 승인하면 업무를 시작할 수 있습니다. 링크는 7일 동안 쓸 수 있습니다.'],
      { label: '초대 받기', url },
      '모르는 초대라면 이 메일을 무시하세요.',
    ),
  };
}

/** 업무 알림 메일에는 알림 내용(사유·메모 등)을 싣지 않는다: 메일함·발신 계정에 사본이 남지 않게. 내용은 로그인 뒤 화면에서 본다 */
const noticeHint = () => `새 알림이 있습니다. ${serviceName()} 에서 내용을 확인하세요.`;

/** 사업체 업무 알림. 법적 고지(required)만 내용을 그대로 싣는다 */
export function noticeMail(to: string, orgName: string, kindLabel: string, message: string, url: string, required = false) {
  return {
    to,
    subject: oneLine(`[${serviceName()}] ${kindLabel} · ${orgName}`),
    ...layout(
      kindLabel,
      [required ? message : noticeHint(), `사업체: ${orgName}`],
      { label: '알림 확인하기', url },
      required ? REQUIRED_NOTICE_FOOTER : '업무 알림 메일은 내 계정 화면에서 끌 수 있습니다.',
    ),
  };
}

/** 내 알림·크리에이터 알림(사업체 범위 밖, 본인에게) */
export function userNoticeMail(to: string, context: string, kindLabel: string, _message: string, url: string) {
  return {
    to,
    subject: oneLine(`[${serviceName()}] ${kindLabel} · ${context}`),
    ...layout(kindLabel, [noticeHint()], { label: '확인하기', url }, '업무 알림 메일은 내 계정 화면에서 끌 수 있습니다.'),
  };
}

/** 약관 개정 개별 통지(수신 설정과 관계없이 보내는 법적 고지) */
export function policyNoticeMail(
  to: string,
  p: { title: string; kindLabel: string; changeLabel: string; effectiveDate: string; changeReason: string },
  url: string,
) {
  return {
    to,
    subject: oneLine(`[${serviceName()}] ${p.kindLabel} 개정 안내 (${p.effectiveDate} 시행)`),
    ...layout(
      `${p.kindLabel} 개정 안내`,
      [
        `${serviceName()} ${p.kindLabel}이(가) ${p.changeLabel}되어 ${p.effectiveDate}부터 시행됩니다.`,
        `개정 사유: ${p.changeReason}`,
        '아래 버튼에서 바뀌기 전과 후를 비교하고 동의 또는 거절을 선택할 수 있습니다. 시행일까지 거절 의사를 밝히지 않으면 개정 약관에 동의한 것으로 봅니다.',
        '개정에 동의하지 않으면 시행일 전에 거절하고 이용계약을 해지할 수 있습니다. 해지하더라도 자료 반환 기간 동안 자료를 내려받을 수 있습니다.',
      ],
      { label: '개정 내용 확인하기', url },
      '이 메일은 약관 개정에 관한 법적 고지로, 알림 메일 수신 설정과 관계없이 발송됩니다.',
    ),
  };
}

/** 개정 안내를 보낸 판의 게시를 시행 전에 취소했을 때(앞서 보낸 개정 안내를 바로잡는 법적 고지) */
export function policyWithdrawnMail(to: string, p: { title: string; kindLabel: string; effectiveDate: string; currentVersion: number | null }, url: string) {
  return {
    to,
    subject: oneLine(`[${serviceName()}] ${p.kindLabel} 개정 취소 안내 (${p.effectiveDate} 시행 예정이던 판)`),
    ...layout(
      `${p.kindLabel} 개정 취소 안내`,
      [
        `앞서 안내드린 ${p.kindLabel} 개정(${p.effectiveDate} 시행 예정)을 시행 전에 취소했습니다. 이 개정은 시행되지 않습니다.`,
        p.currentVersion ? `지금 시행 중인 ${p.currentVersion}판이 그대로 적용됩니다.` : '지금 시행 중인 약관이 그대로 적용됩니다.',
        '이 개정에 대해 동의·거절을 이미 선택하셨더라도 따로 하실 일은 없습니다.',
      ],
      { label: '약관 확인하기', url },
      '이 메일은 약관 개정에 관한 법적 고지로, 알림 메일 수신 설정과 관계없이 발송됩니다.',
    ),
  };
}

/** 필수 고지(자동결제·이용료 변경·계약 해지) 메일 바닥글 */
export const REQUIRED_NOTICE_FOOTER = '이 메일은 결제·계약에 관한 필수 고지로, 알림 메일 수신 설정과 관계없이 발송됩니다.';

/** 운영자 알림(작업 지연·실패, 하루 처리 대기 요약). 개인정보 없이 건수·작업 이름만 담는다 */
export function opsAlertMail(to: string, title: string, lines: string[], url: string): MailMessage {
  return {
    to,
    subject: `[${serviceName()} 운영] ${oneLine(title)}`,
    ...layout(title, lines, { label: '관리자 화면 열기', url }, '운영자에게만 보내는 알림입니다. 관리자 화면 · 운영 알림에서 카카오톡 알림을 연결·해제할 수 있습니다.'),
  };
}

/** 관리자 시스템 상태의 시험 메일(메일 발송 설정 확인용) */
export function systemTestMail(to: string, url: string): MailMessage {
  return {
    to,
    subject: `[${serviceName()} 운영] 시험 메일입니다`,
    ...layout('메일 발송 시험', ['이 메일이 보이면 메일 발송 설정이 정상입니다.'], { label: '시스템 상태 열기', url }, '관리자가 시스템 상태 화면에서 보낸 시험 메일입니다.'),
  };
}

/** 관리자·운영자 초대(대표 주소에서 로그인 → 수락, Google 연결 필수) */
export function staffInviteMail(to: string, roleLabel: string, duties: string[], url: string): MailMessage {
  return {
    to,
    subject: oneLine(`[${serviceName()}] 운영 관리 ${roleLabel}(으)로 초대했습니다`),
    ...layout(
      '운영 관리 초대',
      [
        `${serviceName()} 운영 관리에 ${roleLabel}(으)로 초대했습니다.`,
        ...(duties.length ? [`담당 업무: ${duties.join(', ')}`] : []),
        '이 이메일 주소의 회원 계정으로 로그인하고, 그 계정에 Google 을 연결한 뒤 아래 버튼을 누르세요. 링크는 7일 동안 쓸 수 있습니다.',
      ],
      { label: '초대 받기', url },
      '모르는 초대라면 이 메일을 무시하고 운영 담당자에게 알려 주세요.',
    ),
  };
}

/** 관리자·운영자 지정 변경 알림(기존 전체 관리자에게) */
export function staffChangeMail(to: string, message: string, url: string): MailMessage {
  return {
    to,
    subject: oneLine(`[${serviceName()}] 운영 관리 권한이 바뀌었습니다`),
    ...layout('운영 관리 권한 변경', [message, '본인이 한 일이 아니면 바로 관리자·운영자 화면에서 확인하세요.'], { label: '관리자·운영자 보기', url }, REQUIRED_NOTICE_FOOTER),
  };
}
