import { webOrigin } from '../auth.js';
import { createDb } from '../db/client.js';
import { loadEnv } from '../env.js';
import { recordJobRun } from '../jobs.js';
import { createSmtpMailer } from '../mail/mailer.js';
import { configureMail, dispatchMail } from '../mail/outbox.js';

/** 정기 작업(o4o-retail-mail): 쌓인 알림 메일을 보낸다. 결과는 개수만 출력한다(주소·본문은 출력하지 않음) */
const env = loadEnv();
const mailer = createSmtpMailer(env);
const { db, pool } = createDb(env.DATABASE_URL, { max: 2 });
try {
  if (!mailer) {
    console.log(JSON.stringify({ skipped: 'SMTP 미설정' }));
  } else {
    configureMail({ enabled: true, appOrigin: webOrigin(env) });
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
} finally {
  await pool.end();
}
