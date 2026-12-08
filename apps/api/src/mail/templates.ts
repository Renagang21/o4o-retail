import type { MailMessage } from './mailer.js';

/*
 * 메일 문안. 본문의 사용자 입력(이름·사업체명·알림 문구)은 HTML 로 이스케이프한다.
 * 링크는 서버가 만든 주소만 넣는다.
 */
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** 제목에 줄바꿈이 들어가지 않게 한다 */
const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').trim().slice(0, 150);

function layout(title: string, paragraphs: string[], action?: { label: string; url: string }, footer?: string) {
  const html = `<!doctype html><html lang="ko"><body style="margin:0;padding:24px;background:#f5f7fa;font-family:system-ui,-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;color:#1f2933">
<div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e4e7eb;border-radius:10px;padding:24px">
<div style="font-weight:700;font-size:18px;margin-bottom:16px">O4O <span style="color:#0b69a3">Retail</span></div>
<h1 style="font-size:18px;margin:0 0 12px">${esc(title)}</h1>
${paragraphs.map((p) => `<p style="line-height:1.6;margin:0 0 12px">${esc(p)}</p>`).join('\n')}
${action ? `<p style="margin:20px 0"><a href="${esc(action.url)}" style="display:inline-block;background:#0b69a3;color:#fff;text-decoration:none;padding:10px 18px;border-radius:6px">${esc(action.label)}</a></p><p style="font-size:12px;color:#7b8794;word-break:break-all">버튼이 열리지 않으면 이 주소를 복사해 여세요: ${esc(action.url)}</p>` : ''}
<p style="font-size:12px;color:#9aa5b1;margin-top:24px">${esc(footer ?? '이 메일은 발신 전용입니다. 문의는 O4O Retail 의 내 계정 · 문의 화면을 이용해 주세요.')}</p>
</div></body></html>`;
  const text = [title, '', ...paragraphs, ...(action ? ['', `${action.label}: ${action.url}`] : []), '', footer ?? '이 메일은 발신 전용입니다.'].join('\n');
  return { html, text };
}

export function verifyEmailMail(to: string, name: string, url: string): MailMessage {
  return {
    to,
    subject: '[O4O Retail] 이메일 주소를 확인해 주세요',
    ...layout(
      '이메일 주소 확인',
      [`${name} 님, O4O Retail 가입을 환영합니다.`, '아래 버튼을 눌러 이 이메일 주소가 본인 것임을 확인해 주세요. 링크는 1시간 동안 쓸 수 있습니다.'],
      { label: '이메일 확인하기', url },
      '본인이 가입하지 않았다면 이 메일을 무시하세요.',
    ),
  };
}

export function resetPasswordMail(to: string, name: string, url: string): MailMessage {
  return {
    to,
    subject: '[O4O Retail] 비밀번호 재설정 안내',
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
    subject: oneLine(`[O4O Retail] ${orgName}에서 초대했습니다`),
    ...layout(
      '사업체 초대',
      [`${orgName}에서 ${roleLabel}(으)로 초대했습니다.`, '이 이메일 주소로 가입하거나 로그인한 뒤 아래 버튼을 누르면 초대를 받을 수 있습니다. 경영자가 승인하면 업무를 시작할 수 있습니다. 링크는 7일 동안 쓸 수 있습니다.'],
      { label: '초대 받기', url },
      '모르는 초대라면 이 메일을 무시하세요.',
    ),
  };
}

export function noticeMail(to: string, orgName: string, kindLabel: string, message: string, url: string) {
  return {
    to,
    subject: oneLine(`[O4O Retail] ${kindLabel} · ${orgName}`),
    ...layout(
      kindLabel,
      [message, `사업체: ${orgName}`],
      { label: '알림 확인하기', url },
      '업무 알림 메일은 내 계정 화면에서 끌 수 있습니다.',
    ),
  };
}
