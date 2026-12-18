import nodemailer from 'nodemailer';
import type { Env } from '../env.js';
import { serviceNames } from '@o4o-retail/shared';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** 메일 보내기. 실패하면 예외를 던진다(호출하는 쪽이 기록·재시도). */
export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

/** SMTP 발송 (약국과 같은 방식: Gmail SMTP 587 STARTTLS + 앱 비밀번호) */
export function createSmtpMailer(env: Env): Mailer | null {
  if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS) return null;
  const secure = env.SMTP_SECURE === 'true';
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure,
    // 587 에서는 STARTTLS 를 반드시 쓴다(평문 전송 금지)
    requireTLS: !secure,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  const from = { name: env.EMAIL_FROM_NAME ?? serviceNames[env.APP_SERVICE], address: env.EMAIL_FROM ?? env.SMTP_USER };
  return {
    async send(m) {
      await transport.sendMail({ from, to: m.to, subject: m.subject, text: m.text, html: m.html });
    },
  };
}

/** 오류 문구에서 주소·비밀값으로 보일 수 있는 부분을 줄여 기록한다 */
export function safeMailError(err: unknown): string {
  const e = err as { code?: string; responseCode?: number; message?: string };
  const parts = [e.code, e.responseCode ? String(e.responseCode) : undefined].filter(Boolean);
  return (parts.length ? parts.join(' ') : (e.message ?? 'error')).slice(0, 200);
}
