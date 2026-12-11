import { webOrigin } from '../auth.js';
import { createDb } from '../db/client.js';
import { loadEnv } from '../env.js';
import { recordJobRun } from '../jobs.js';
import { createSmtpMailer } from '../mail/mailer.js';
import { configureMail, dispatchMail } from '../mail/outbox.js';
import { runOpsAlerts } from '../modules/ops-alerts.js';
import { createGrantBox, kakaoFromEnv } from '../ops-kakao.js';

/**
 * 정기 작업(o4o-retail-mail, 10분마다): 쌓인 알림 메일을 보내고, 운영자 알림(작업 지연·실패, 하루 처리 대기 요약)을 판단해 보낸다.
 * 결과는 개수만 출력한다(주소·본문은 출력하지 않음).
 */
const env = loadEnv();
const mailer = createSmtpMailer(env);
const { db, pool } = createDb(env.DATABASE_URL, { max: 2 });
try {
  configureMail({ enabled: !!mailer, appOrigin: webOrigin(env) });
  if (!mailer) {
    console.log(JSON.stringify({ skipped: 'SMTP 미설정' }));
  } else {
    const total = await recordJobRun(db, 'mail-dispatch', async () => {
      const t = { claimed: 0, sent: 0, failed: 0 };
      // 한 번 실행에 최대 10묶음(200통)
      for (let i = 0; i < 10; i++) {
        const r = await dispatchMail(db, mailer, { limit: 20 });
        t.claimed += r.claimed;
        t.sent += r.sent;
        t.failed += r.failed;
        if (r.claimed < 20) break;
      }
      return t;
    });
    console.log(JSON.stringify(total));
  }
  // 메일이 꺼져 있어도 카카오톡 알림·기록은 돈다
  const alerts = await recordJobRun(db, 'ops-alerts', () =>
    runOpsAlerts(db, {
      mailer,
      kakao: kakaoFromEnv(env),
      box: env.BILLING_ENCRYPTION_KEY ? createGrantBox(env.BILLING_ENCRYPTION_KEY) : null,
      appOrigin: webOrigin(env),
      kakaoDailyLimit: env.OPS_KAKAO_DAILY_LIMIT,
    }),
  );
  console.log(JSON.stringify({ opsAlerts: alerts }));
} finally {
  await pool.end();
}
