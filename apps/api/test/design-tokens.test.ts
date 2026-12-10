import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { TOKENS } from '../src/design/tokens.js';

/*
 * 디자인 토큰 대조(기준서 RETAIL-DESIGN-SYSTEM-V1 7장):
 * 서버 화면·메일의 토큰 값이 웹 앱 tokens.css 와 같고, 서버 화면 CSS·메일에 토큰 밖 색(hex)을 쓰지 않는다.
 */
const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8');
const webTokens = read('../../web/src/styles/tokens.css');

describe('디자인 토큰', () => {
  it('서버 토큰 값이 웹 앱 tokens.css 와 같다', () => {
    for (const [name, value] of Object.entries(TOKENS)) {
      const m = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{3,8})\\s*;`).exec(webTokens);
      expect(m?.[1]?.toLowerCase(), `--${name}`).toBe(value.toLowerCase());
    }
  });

  it('공개 화면·메일 코드에는 토큰 밖 색(hex)이 없다', () => {
    for (const file of ['../src/modules/public-pages.ts', '../src/mail/templates.ts']) {
      const hex = read(file).match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b(?![0-9a-fA-F])/g) ?? [];
      // HTML 문자 참조(&#39; 등)는 색이 아니다
      expect(hex.filter((h) => !/^#\d{2,3}$/.test(h)), file).toEqual([]);
    }
  });
});

describe('서버 상태 화면', () => {
  it('화면(TV) 재시도 간격은 두 배씩 늘어 5분에서 멈춘다', async () => {
    const { screenRetrySeconds } = await import('../src/modules/public-pages.js');
    expect([0, 1, 2, 3, 4, 20].map((n) => screenRetrySeconds(30, n))).toEqual([30, 60, 120, 240, 300, 300]);
  });

  it('일시 오류: TV 는 ?retry= 를 늘려 다시 열고, 휴대폰은 다시 시도 단추. 토큰 CSS 가 들어 있다', async () => {
    const Fastify = (await import('fastify')).default;
    const { temporaryErrorPage } = await import('../src/modules/public-pages.js');
    const app = Fastify();
    app.get('/pub/*', async (request, reply) => temporaryErrorPage(reply, request.url));
    app.post('/pub/s/:key/call', async (request, reply) => temporaryErrorPage(reply, request.url));
    const tv = await app.inject({ method: 'GET', url: '/pub/s/screen-key-1?i=2&retry=2' });
    expect(tv.statusCode).toBe(503);
    expect(tv.headers['retry-after']).toBe('120');
    expect(tv.body).toContain('content="120;url=/pub/s/screen-key-1?i=2&amp;retry=3"');
    expect(tv.body).toContain('--accent:#127566');
    expect(tv.body).toContain('class="screen"');
    const call = await app.inject({ method: 'POST', url: '/pub/s/screen-key-1/call' });
    expect(call.body).toContain('url=/pub/s/screen-key-1?retry=1');
    const phone = await app.inject({ method: 'GET', url: '/pub/q/qr-code-123' });
    expect(phone.body).toContain('class="retry"');
    expect(phone.body).not.toContain('http-equiv="refresh"');
    await app.close();
  });
});
