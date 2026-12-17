import { count, eq } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { aiConnectionUsage, oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken } from '../db/schema/index.js';

/*
 * OAuth 클라이언트 하나 지우기(비밀값이 노출된 클라이언트 폐기용, 두 서비스 공통).
 *   node dist/scripts/oauth-client-remove.js --client <client_id>          미리보기
 *   node dist/scripts/oauth-client-remove.js --client <client_id> --apply  지우기
 * 미리보기는 이름·콜백 주소·딸린 토큰·동의·이용 기록 수만 낸다(비밀값은 읽지도 내지도 않는다).
 * 지우기는 클라이언트 한 줄을 지우고, 딸린 토큰·동의·이용 기록은 외래 키(cascade)로 같은 트랜잭션에서 함께 지워진다.
 */
export async function oauthClientRemoval(db: Db, clientId: string, apply: boolean) {
  return db.transaction(async (tx) => {
    const [client] = await tx
      .select({ name: oauthClient.name, redirectUris: oauthClient.redirectUris, createdAt: oauthClient.createdAt })
      .from(oauthClient)
      .where(eq(oauthClient.clientId, clientId))
      .for('update');
    if (!client) return { found: false as const, clientId };
    const n = async (table: typeof oauthConsent | typeof oauthRefreshToken | typeof oauthAccessToken | typeof aiConnectionUsage) =>
      Number((await tx.select({ n: count() }).from(table).where(eq(table.clientId, clientId)))[0]?.n ?? 0);
    const linked = {
      consents: await n(oauthConsent),
      refreshTokens: await n(oauthRefreshToken),
      accessTokens: await n(oauthAccessToken),
      usage: await n(aiConnectionUsage),
    };
    if (apply) await tx.delete(oauthClient).where(eq(oauthClient.clientId, clientId));
    return { found: true as const, clientId, ...client, linked, removed: apply };
  });
}

async function main() {
  const args = process.argv.slice(2);
  const at = args.indexOf('--client');
  const clientId = at >= 0 ? args[at + 1] : undefined;
  const url = process.env.DATABASE_URL;
  if (!clientId || !url) {
    console.error('사용법: DATABASE_URL=... node dist/scripts/oauth-client-remove.js --client <client_id> [--apply]');
    process.exit(1);
  }
  const { createDb } = await import('../db/client.js');
  const { db, pool } = createDb(url);
  try {
    const result = await oauthClientRemoval(db, clientId, args.includes('--apply'));
    console.log(JSON.stringify(result.found && !result.removed ? { ...result, note: '--apply 를 붙이면 지웁니다' } : result, null, 2));
    if (!result.found) process.exitCode = 2;
  } finally {
    await pool.end();
  }
}

if (process.argv[1]?.match(/oauth-client-remove\.(js|ts)$/)) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
