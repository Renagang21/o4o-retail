import { buildApp } from './app.js';
import { loadEnv } from './env.js';
import { installOutboundRetry } from './http/outbound-retry.js';

installOutboundRetry();

const env = loadEnv();
const { app } = await buildApp(env);
await app.listen({ port: env.PORT, host: '0.0.0.0' });

// Cloud Run 은 인스턴스를 내리기 전에 SIGTERM 을 보내고 10초를 기다린다.
// 받던 요청을 마치고 DB 연결을 닫는다(onClose 훅).
let closing = false;
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    if (closing) return;
    closing = true;
    const timer = setTimeout(() => process.exit(1), 8000);
    timer.unref();
    app
      .close()
      .then(() => process.exit(0))
      .catch((err) => {
        app.log.error({ err }, 'shutdown failed');
        process.exit(1);
      });
  });
}
