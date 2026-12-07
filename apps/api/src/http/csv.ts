import type { FastifyReply } from 'fastify';

/** 엑셀이 수식으로 읽지 않도록 =,+,-,@ 로 시작하는 칸은 앞에 ' 를 붙인다 */
export const csvCell = (v: unknown) => {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const csvRows = (head: string[], rows: unknown[][]) => [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');

/** 한국 시각 YYYY-MM-DD HH:mm */
export const kstText = (d: Date | null) => (d ? new Date(d.getTime() + 9 * 3600_000).toISOString().replace('T', ' ').slice(0, 16) : '');

/** 엑셀에서 한글이 깨지지 않도록 BOM 을 붙여 보낸다 */
export function sendCsv(reply: FastifyReply, filename: string, body: string) {
  return reply
    .header('content-type', 'text/csv; charset=utf-8')
    .header('content-disposition', `attachment; filename="${filename.replace(/[^\w.-]/g, '_')}"`)
    .header('cache-control', 'no-store')
    .send(`﻿${body}`);
}
