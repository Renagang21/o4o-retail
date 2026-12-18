import { and, count, eq, ne } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { account, session, user } from '../db/schema/index.js';

/*
 * 회원 한 명의 로그인 메일만 바꾸기(retailtok 전용 운영 작업).
 *   node dist/scripts/user-email-change.js --from <옛 메일> --to <새 메일>          미리보기
 *   node dist/scripts/user-email-change.js --from <옛 메일> --to <새 메일> --apply  바꾸기
 * 같은 user id 를 그대로 두므로 매장·구성원·AI 연결 동의·토큰·비밀번호는 그대로다. auth_user.email 한 칸만 바뀐다.
 * 메일 확인 상태(emailVerified)는 그대로 둔다: 운영자가 확인한 주소로 옮기는 작업이고, 바꾼 뒤에도 같은 비밀번호로 바로 로그인해야 한다.
 * 새 메일을 이미 다른 회원이 쓰면 멈춘다. 출력에는 메일 값을 가린 형태로만 내고, 계정 수·세션 수만 보인다.
 */
export const mask = (email: string) => {
  const [local = '', domain = ''] = email.split('@');
  return `${local.slice(0, 2)}***@${domain.slice(0, 1)}***`;
};

const normalize = (email: string) => email.trim().toLowerCase();
const EMAIL = /^[^@\s,]+@[^@\s,]+\.[^@\s,]+$/;

export async function userEmailChange(db: Db, fromRaw: string, toRaw: string, apply: boolean) {
  const from = normalize(fromRaw);
  const to = normalize(toRaw);
  const shown = { from: mask(from), to: mask(to) };
  if (!EMAIL.test(to)) return { ok: false as const, ...shown, reason: '새 메일 형식이 맞지 않습니다' };
  if (from === to) return { ok: false as const, ...shown, reason: '옛 메일과 새 메일이 같습니다' };
  return db.transaction(async (tx) => {
    const [found] = await tx.select({ id: user.id, withdrawnAt: user.withdrawnAt }).from(user).where(eq(user.email, from)).for('update');
    if (!found) return { ok: false as const, ...shown, reason: '옛 메일의 회원이 없습니다' };
    if (found.withdrawnAt) return { ok: false as const, ...shown, reason: '탈퇴한 회원입니다' };
    const [taken] = await tx.select({ id: user.id }).from(user).where(eq(user.email, to));
    if (taken) return { ok: false as const, ...shown, reason: '새 메일을 이미 다른 회원이 씁니다' };
    const n = async (q: Promise<{ n: number }[]>) => Number((await q)[0]?.n ?? 0);
    const preview = {
      credential: (await n(tx.select({ n: count() }).from(account).where(and(eq(account.userId, found.id), eq(account.providerId, 'credential'))))) > 0,
      socialLinks: await n(tx.select({ n: count() }).from(account).where(and(eq(account.userId, found.id), ne(account.providerId, 'credential')))),
      sessions: await n(tx.select({ n: count() }).from(session).where(eq(session.userId, found.id))),
    };
    if (apply) await tx.update(user).set({ email: to, updatedAt: new Date() }).where(eq(user.id, found.id));
    return { ok: true as const, ...shown, ...preview, changed: apply };
  });
}

async function main() {
  const args = process.argv.slice(2);
  const arg = (name: string) => {
    const at = args.indexOf(name);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const from = arg('--from');
  const to = arg('--to');
  const url = process.env.DATABASE_URL;
  if (!from || !to || !url) {
    console.error('사용법: DATABASE_URL=... APP_SERVICE=retailtok node dist/scripts/user-email-change.js --from <옛 메일> --to <새 메일> [--apply]');
    process.exit(1);
  }
  if (process.env.APP_SERVICE !== 'retailtok') {
    console.error('retailtok 서비스(APP_SERVICE=retailtok)에서만 실행합니다.');
    process.exit(1);
  }
  const { createDb } = await import('../db/client.js');
  const { db, pool } = createDb(url);
  try {
    const result = await userEmailChange(db, from, to, args.includes('--apply'));
    console.log(JSON.stringify(result.ok && !result.changed ? { ...result, note: '--apply 를 붙이면 바꿉니다' } : result, null, 2));
    if (!result.ok) process.exitCode = 2;
  } finally {
    await pool.end();
  }
}

if (process.argv[1]?.match(/user-email-change\.(js|ts)$/)) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
