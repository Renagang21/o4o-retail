import { webOrigin } from '../auth.js';
import { createSecretBox } from '../billing/crypto.js';
import { createBilling } from '../billing/service.js';
import { createTossClient } from '../billing/toss.js';
import { runContractTasks } from '../contract.js';
import { createDb } from '../db/client.js';
import { loadEnv } from '../env.js';
import { recordJobRun } from '../jobs.js';
import { runDeadlineReminders } from '../reminders.js';
import { createSmtpMailer } from '../mail/mailer.js';
import { configureMail } from '../mail/outbox.js';

/**
 * 하루 한 번 실행하는 작업: 이용료 인상 동의 요청(30일 안) → 자동결제 사전 안내(7일 전) → 계약 해지 알림·종료 → 구독 갱신 → 마감 하루 전 알림.
 * 여러 번 실행해도 이중 청구·중복 안내가 없다.
 */
const env = loadEnv();
const { db, pool } = createDb(env.DATABASE_URL);
try {
  const billing = createBilling({
    db,
    toss: env.TOSS_SECRET_KEY ? createTossClient(env.TOSS_SECRET_KEY) : null,
    box: env.BILLING_ENCRYPTION_KEY ? createSecretBox(env.BILLING_ENCRYPTION_KEY) : null,
  });
  // 법정 고지(자동결제 예정·계약 종료) 메일을 쌓으려면 메일 설정이 있어야 한다(보내기는 o4o-retail-mail 작업)
  configureMail({ enabled: Boolean(createSmtpMailer(env)), appOrigin: webOrigin(env) });
  const out = await recordJobRun(db, 'billing-renew', async () => {
    const priceConsents = await billing.runPriceConsentRequests();
    const notices = await billing.runRenewalNotices();
    const contracts = await runContractTasks(db);
    const renewals = await billing.runRenewals();
    return { priceConsents, notices, contracts, renewals };
  });
  // 마감 하루 전 알림(같은 하루 작업에서 따로 기록)
  const reminders = await recordJobRun(db, 'reminders', () => runDeadlineReminders(db));
  console.log(JSON.stringify({ ...out, reminders }));
} finally {
  await pool.end();
}
