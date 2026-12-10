import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mcpToolCatalog } from '../src/mcp.js';

// ChatGPT 플러그인 제출 패키지(integrations/chatgpt-plugin) 형식 검사.
// 기준: OpenAI 공식 제출 문서(plugins/deploy/submission, plugin-guidelines) — 2026-12-09 확인.
const dir = resolve(__dirname, '../../../integrations/chatgpt-plugin');
const plugin = JSON.parse(readFileSync(resolve(dir, 'plugin.json'), 'utf8'));
const mcp = JSON.parse(readFileSync(resolve(dir, 'mcp.json'), 'utf8'));
const ext = plugin.extensions['com.openai'];
const tools = new Set(mcpToolCatalog().map((t) => t.name));

describe('ChatGPT 플러그인 제출 패키지', () => {
  it('목록 문구 길이·필수 주소', () => {
    const i = ext.interface;
    expect(i.displayName.length).toBeLessThanOrEqual(30);
    expect(i.displayName).not.toMatch(/plugin|mcp/i);
    expect(i.shortDescription.length).toBeLessThanOrEqual(30);
    expect(i.longDescription.length).toBeLessThanOrEqual(4000);
    expect(i.developerName.length).toBeLessThanOrEqual(80);
    for (const k of ['websiteURL', 'supportURL', 'privacyPolicyURL', 'termsOfServiceURL']) expect(i[k], k).toMatch(/^https:\/\/o4o-retail\.co\.kr/);
    expect(i.defaultPrompt.length).toBeLessThanOrEqual(3);
    for (const p of i.defaultPrompt) expect(p.length).toBeLessThanOrEqual(128);
    // 공식 로고 PNG(정사각형 512): 첫 바이트가 PNG 서명이고 가로·세로가 같다
    const logo = readFileSync(resolve(dir, i.logo));
    expect(logo.subarray(1, 4).toString('latin1')).toBe('PNG');
    expect([logo.readUInt32BE(16), logo.readUInt32BE(20)]).toEqual([512, 512]);
  });

  it('설명에 가격·홍보·약국 표현이 없다', () => {
    const text = JSON.stringify(ext.interface) + JSON.stringify(ext.publication);
    expect(text).not.toMatch(/무료|할인|요금|price plan|free trial|약국|pharmac/i);
  });

  it('심사 사례: 양성 정확히 5개(도구는 실제 존재), 음성 정확히 3개, 자격증명 없음', () => {
    const { positive, negative } = ext.review.test_cases;
    expect(positive).toHaveLength(5);
    expect(negative).toHaveLength(3);
    for (const c of positive) {
      expect(c.description && c.prompt && c.expected_behavior).toBeTruthy();
      for (const t of String(c.tools_triggered).split(',').map((s) => s.trim())) expect(tools.has(t), t).toBe(true);
    }
    for (const c of negative) expect(c.description && c.prompt).toBeTruthy();
    expect(ext.review.demo_recording_url === undefined || /^https:\/\//.test(ext.review.demo_recording_url)).toBe(true);
    expect(ext.review.commerce).toBe(false);
    expect(JSON.stringify(plugin)).not.toMatch(/password|비밀번호|test_credentials/i);
  });

  it('MCP 연결 정보는 운영 주소·OAuth DCR', () => {
    const s = mcp.mcpServers['o4o-retail'];
    expect(s.type).toBe('streamable-http');
    expect(s.url).toBe('https://o4o-retail.co.kr/mcp');
    const a = s.extensions['com.openai'].auth;
    expect(a).toMatchObject({
      type: 'oauth',
      authorizationUrl: 'https://o4o-retail.co.kr/api/auth/oauth2/authorize',
      tokenUrl: 'https://o4o-retail.co.kr/api/auth/oauth2/token',
      registrationUrl: 'https://o4o-retail.co.kr/api/auth/oauth2/register',
      client: { mode: 'dcr' },
    });
  });
});
