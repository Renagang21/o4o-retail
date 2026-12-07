import { createSecretBox } from '../billing/crypto.js';
import { createBilling } from '../billing/service.js';
import { createTossClient } from '../billing/toss.js';
import { createDb } from '../db/client.js';
import { loadEnv } from '../env.js';

/** 하루 한 번 실행하는 구독 갱신 작업. 여러 번 실행해도 이중 청구되지 않는다. */
const env = loadEnv();
const { db, pool } = createDb(env.DATABASE_URL);
try {
  const billing = createBilling({
    db,
    toss: env.TOSS_SECRET_KEY ? createTossClient(env.TOSS_SECRET_KEY) : null,
    box: env.BILLING_ENCRYPTION_KEY ? createSecretBox(env.BILLING_ENCRYPTION_KEY) : null,
  });
  console.log(JSON.stringify(await billing.runRenewals()));
} finally {
  await pool.end();
}
