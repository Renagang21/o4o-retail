import { describe, expect, it } from 'vitest';
import { ALIMTALK_TEMPLATES, alimtalkStatus, createAlimtalk, templateVariables } from '../src/alimtalk.js';

/** 알림톡 준비: 기본 꺼짐(보내지 않음), 검수에 올릴 템플릿 변수 점검 */
describe('알림톡 준비', () => {
  it('기본은 꺼져 있고 아무것도 보내지 않는다', async () => {
    const p = createAlimtalk({ ALIMTALK_PROVIDER: 'none' });
    expect(await p.send({ to: '01000000000', templateCode: 'X', variables: {} })).toEqual({ sent: false, reason: 'disabled' });
    expect(alimtalkStatus(p).enabled).toBe(false);
  });

  it('템플릿 문구의 변수가 선언과 맞고, 광고성 표현이 없다', () => {
    for (const [kind, t] of Object.entries(ALIMTALK_TEMPLATES)) {
      expect([...new Set(templateVariables(t!.text))].sort(), kind).toEqual([...t!.variables].sort());
      expect(t!.text).not.toMatch(/할인|이벤트|광고|혜택/);
      expect(t!.text.length).toBeLessThanOrEqual(1000);
    }
  });
});
