import { mkdtempSync, readFileSync, writeFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MCP_OFFLINE_SCOPE } from '@o4o-retail/shared';
import { MCP_SCOPES } from '../src/auth.js';
import { describe, expect, it } from 'vitest';
import { mcpToolCatalog } from '../src/mcp.js';

// ChatGPT 플러그인 제출 패키지(integrations/chatgpt-plugin) 형식 검사.
// 기준: OpenAI 공식 제출 문서(plugins/deploy/submission, plugin-guidelines) — 2026-12-09 확인.
const dir = resolve(__dirname, '../../../integrations/chatgpt-plugin');
const plugin = JSON.parse(readFileSync(resolve(dir, 'plugin.json'), 'utf8'));
const mcp = JSON.parse(readFileSync(resolve(dir, 'mcp.json'), 'utf8'));
const ext = plugin.extensions['com.openai'];
// 제출 패키지가 가리키는 도구는 ChatGPT 연결에 실제로 등록되는 묶음(PC 5개 제외)에 있어야 한다
const tools = new Set(mcpToolCatalog('chatgpt').map((t) => t.name));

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
    expect(i.capabilities.length).toBeLessThanOrEqual(20);
    for (const c of i.capabilities) expect(c.length).toBeLessThanOrEqual(120);
    expect(plugin.name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(plugin.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(i.category).toBeTruthy();
    for (const p of i.defaultPrompt) expect(p.length).toBeLessThanOrEqual(128);
    // 공식 로고 PNG(정사각형 512): 첫 바이트가 PNG 서명이고 가로·세로가 같다
    const logo = readFileSync(resolve(dir, i.logo));
    expect(logo.subarray(1, 4).toString('latin1')).toBe('PNG');
    expect([logo.readUInt32BE(16), logo.readUInt32BE(20)]).toEqual([512, 512]);
  });

  it('composerIcon 은 정사각 PNG, brandColor 는 로고 청록(웹 --accent)이고 흰 배경 대비 2:1 이상', () => {
    const i = ext.interface;
    const icon = readFileSync(resolve(dir, i.composerIcon));
    expect(icon.subarray(1, 4).toString('latin1')).toBe('PNG');
    expect(icon.readUInt32BE(16)).toBe(icon.readUInt32BE(20));
    expect(icon.readUInt32BE(16)).toBeGreaterThanOrEqual(48);
    expect(i.brandColor).toMatch(/^#[0-9A-Fa-f]{6}$/);
    const tokens = readFileSync(resolve(__dirname, '../../web/src/styles/tokens.css'), 'utf8');
    expect(tokens.toLowerCase()).toContain(`--accent: ${i.brandColor.toLowerCase()};`);
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    expect((1 + 0.05) / (lum(i.brandColor) + 0.05)).toBeGreaterThanOrEqual(2);
  });

  it('온보딩 skill 하나: 이름·설명 머리말, 사업체 고르기·웹에서 하는 일·확인 대기 안내, 실제 도구 이름만', () => {
    const md = readFileSync(resolve(dir, 'skills/o4o-retail-start/SKILL.md'), 'utf8');
    const front = /^---\nname: ([a-z0-9-]+)\ndescription: (.+)\n---\n/.exec(md);
    expect(front?.[1]).toBe('o4o-retail-start');
    expect(front![2]!.length).toBeLessThanOrEqual(1024);
    expect(md).toContain('workspace');
    expect(md).toMatch(/web app/);
    expect(md).toMatch(/confirm/);
    for (const m of md.matchAll(/`([a-z_]+)`/g)) {
      if (/^(orgId|requestId|expectedUpdatedAt|updatedAt|screenUrl|nextAction|hasMore|defaultOrgs|applyUrl|tools|getting_started)$/.test(m[1]!)) continue;
      if (m[1] === m[1]!.toUpperCase()) continue;
      expect(tools.has(m[1]!), m[1]).toBe(true);
    }
    expect(md).not.toMatch(/약국|pharmac/i);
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
    expect(ext.review.commerce_description).toMatch(/outside O4O Retail/);
    expect(ext.publication.release_notes.length).toBeGreaterThan(20);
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
    // 처음 연결 때 모든 동의 범위와 갱신 토큰(offline_access)을 함께 요청한다
    // ChatGPT 연결은 범용 PC 도구를 쓰지 않으므로 pc:use 를 요청하지 않는다(R1-6)
    expect(a.baseScopes).toEqual([...MCP_SCOPES.filter((s) => s !== 'pc:use'), MCP_OFFLINE_SCOPE]);
  });
});

describe('제출 ZIP 스크립트(scripts/build-chatgpt-plugin-zip.mjs)', () => {
  const script = pathToFileURL(resolve(__dirname, '../../../scripts/build-chatgpt-plugin-zip.mjs')).href;

  it('고정된 파일만 넣고, 지금 패키지는 검사를 통과한다', async () => {
    const m = await import(script);
    expect(m.checkPluginFiles()).toEqual([]);
    const r = m.buildPluginZip();
    expect(r.files).toEqual(['plugin.json', 'mcp.json', 'assets/logo.png', 'skills/o4o-retail-start/SKILL.md']);
    // ZIP 끝 레코드의 항목 수
    const zip: Buffer = r.zip;
    expect(zip.readUInt32LE(zip.length - 22)).toBe(0x06054b50);
    expect(zip.readUInt16LE(zip.length - 12)).toBe(4);
    // 같은 입력이면 같은 ZIP
    expect(Buffer.compare(zip, m.buildPluginZip().zip)).toBe(0);
  });

  it('자격증명 같은 문자열이나 목록 밖 파일이 있으면 만들지 않는다', async () => {
    const m = await import(script);
    const tmp = mkdtempSync(join(tmpdir(), 'plugin-'));
    cpSync(dir, tmp, { recursive: true });
    const p = JSON.parse(readFileSync(join(tmp, 'plugin.json'), 'utf8'));
    p.extensions['com.openai'].review.reviewer_note = 'login reviewer@example.test password abc';
    writeFileSync(join(tmp, 'plugin.json'), JSON.stringify(p));
    writeFileSync(join(tmp, '.env'), 'X=1');
    const problems: string[] = m.checkPluginFiles(tmp);
    expect(problems.some((x) => x.includes('plugin.json'))).toBe(true);
    expect(problems.some((x) => x.includes('.env'))).toBe(true);
    expect(() => m.buildPluginZip({ dir: tmp })).toThrow();
  });
});

/**
 * 공통 20개 후보판(integrations/chatgpt-plugin-17, 2.0.0, 폴더 이름은 그대로). 모든 외부 AI 연결에 공통 17 + PC 3(대표자 결정 2026-12-19).
 * o4o-management #45(2026-12-22): 검증 후보. 개수·제출 범위 최종 확정은 별도. 바뀌는 파일(plugin.json·SKILL.md·mcp.json)만 두고 나머지는 지금 심사본을 쓴다.
 */
describe('ChatGPT 플러그인 제출 묶음 — 공통 20개 후보판', () => {
  const next = resolve(__dirname, '../../../integrations/chatgpt-plugin-17');
  const p17 = JSON.parse(readFileSync(resolve(next, 'plugin.json'), 'utf8'));
  const e17 = p17.extensions['com.openai'];
  const common = new Set(mcpToolCatalog('chatgpt', 'unified').map((t) => t.name));
  const pcTools = new Set(mcpToolCatalog('chatgpt', 'unified').filter((t) => t.consent === 'pc:use').map((t) => t.name));
  const script = pathToFileURL(resolve(__dirname, '../../../scripts/build-chatgpt-plugin-zip.mjs')).href;

  it('목록 문구 길이·주소·이름은 심사본과 같은 규칙, 이름·주소·로고는 심사본과 같다', () => {
    const i = e17.interface;
    expect(p17.name).toBe(plugin.name);
    expect(i.displayName).toBe(ext.interface.displayName);
    expect(i.shortDescription.length).toBeLessThanOrEqual(30);
    expect(i.longDescription.length).toBeLessThanOrEqual(4000);
    expect(i.defaultPrompt.length).toBeLessThanOrEqual(3);
    for (const p of i.defaultPrompt) expect(p.length).toBeLessThanOrEqual(128);
    for (const c of i.capabilities) expect(c.length).toBeLessThanOrEqual(120);
    for (const k of ['websiteURL', 'supportURL', 'privacyPolicyURL', 'termsOfServiceURL', 'logo', 'composerIcon', 'brandColor', 'category']) expect(i[k], k).toBe(ext.interface[k]);
    expect(e17.onboardingSkill).toBe(ext.onboardingSkill);
    expect(JSON.stringify(p17)).not.toMatch(/password|비밀번호|test_credentials|무료|할인|약국|pharmac/i);
  });

  it('심사 사례: 양성 6(도구는 모두 공통 20개 안, PC 3개를 쓰는 사례 하나)·음성 4(PC 범위 밖 요청 하나)', () => {
    const { positive, negative } = e17.review.test_cases;
    expect(common.size).toBe(20);
    expect([...pcTools].sort()).toEqual(['get_pc_connection', 'get_pc_task', 'request_pc_task']);
    expect(positive).toHaveLength(6);
    expect(negative).toHaveLength(4);
    const triggered = positive.flatMap((c: { tools_triggered: string }) => c.tools_triggered.split(',').map((x) => x.trim()));
    for (const t of pcTools) expect(triggered, t).toContain(t);
    expect(JSON.stringify(e17)).not.toMatch(/\b17 tools\b/);
    for (const c of positive) {
      expect(c.description && c.prompt && c.expected_behavior).toBeTruthy();
      for (const t of String(c.tools_triggered).split(',').map((s) => s.trim())) expect(common.has(t), t).toBe(true);
    }
    expect(e17.review.commerce).toBe(false);
    for (const [, t] of Object.entries(e17.publication.translations) as [string, { subtitle: string; description: string }][]) {
      expect(t.subtitle.length).toBeLessThanOrEqual(30);
      expect(t.description.length).toBeLessThanOrEqual(4000);
    }
  });

  it('첫 사용 안내는 공통 20개 도구만 가리키고 PC 3개를 포함해 모두를 다룬다', () => {
    const md = readFileSync(resolve(next, 'skills/o4o-retail-start/SKILL.md'), 'utf8');
    const front = /^---\nname: ([a-z0-9-]+)\ndescription: (.+)\n---\n/.exec(md);
    expect(front?.[1]).toBe('o4o-retail-start');
    expect(front![2]!.length).toBeLessThanOrEqual(1024);
    const named = new Set<string>();
    for (const m of md.matchAll(/`([a-z_]+)`/g)) {
      if (/^(orgId|requestId|screenUrl|nextAction|hasMore|defaultOrgs|applyUrl|tools|waiting_for_user)$/.test(m[1]!)) continue;
      expect(common.has(m[1]!), m[1]).toBe(true);
      named.add(m[1]!);
    }
    // 첫 사용 안내에 이름이 없어도 되는 도구: 설명만으로 고르는 조회·답하기 도구
    for (const t of pcTools) expect(named.has(t), t).toBe(true);
    // 첫 답변 가이드 1회(공개 역할별 시작, 강제 이동 없이 바로 업무)와 다시 연결할 때 같은 계정 확인(#45 7939054052)
    expect(md).toContain('[O4O 이용 가이드 보기](https://o4o-retail.co.kr/start/store)');
    // 역할 분기(#45 7942837525): 경영자 요청은 역할별 안내 1회 + 바로 업무, 소비자 요청은 안내·가입 권유 없이 바로 조회
    const first = md.slice(md.indexOf('## 0. First reply'), md.indexOf('## 1.'));
    expect(first).toMatch(/Business requests[^\n]*show the guide for that role once/);
    expect(first).toMatch(/Do not repeat it later/);
    expect(first).toMatch(/Then do what the user asked right away\. Do not make reading a guide, signing up or choosing a role a step/);
    expect(first).toMatch(/Customer requests[^\n]*answer directly[^\n]*Show no guide link, and do not suggest signing up as a store/);
    expect(first.match(/o4o-retail\.co\.kr\/start\//g)).toHaveLength(1);
    expect(md).toMatch(/Customer requests need no business: do not call `workspace` for them/);
    expect(md).toMatch(/connect again with that same account/);
    expect(md).toMatch(/Never continue with another account/);
    const unnamed = [...common].filter((t) => !named.has(t)).sort();
    const quiet = ['add_listings', 'list_customer_messages', 'list_listings', 'list_orders', 'reply_customer_message'];
    for (const t of unnamed) expect(quiet, t).toContain(t);
  });

  it('mcp.json: 주소·OAuth 는 심사본과 같고, 동의 범위는 20개 도구가 실제로 쓰는 것(pc:use 포함, 동의 화면에서 선택·기본 꺼짐)과 offline_access 만', () => {
    const base = JSON.parse(readFileSync(resolve(__dirname, '../../../integrations/chatgpt-plugin/mcp.json'), 'utf8'));
    const m17 = JSON.parse(readFileSync(resolve(next, 'mcp.json'), 'utf8'));
    const auth = (m: typeof base) => m.mcpServers['o4o-retail'].extensions['com.openai'].auth;
    const { baseScopes, ...rest } = auth(m17);
    const { baseScopes: _b, ...baseRest } = auth(base);
    expect(rest).toEqual(baseRest);
    expect(m17.mcpServers['o4o-retail'].url).toBe(base.mcpServers['o4o-retail'].url);
    const used = new Set(mcpToolCatalog('chatgpt', 'unified').map((t) => t.consent).filter(Boolean));
    expect(used.has('pc:use')).toBe(true);
    expect(baseScopes).toEqual([...MCP_SCOPES.filter((sc) => used.has(sc)), MCP_OFFLINE_SCOPE]);
  });

  it('--next ZIP: 20개 후보판 파일을 우선하고 나머지는 심사본에서 가져와 검사를 통과한다', async () => {
    const m = await import(script);
    expect(m.checkPluginFiles(dir, m.NEXT_DIR)).toEqual([]);
    const r = m.buildPluginZip({ overlay: m.NEXT_DIR });
    expect(r.files).toEqual(['plugin.json', 'mcp.json', 'assets/logo.png', 'skills/o4o-retail-start/SKILL.md']);
    expect(Buffer.compare(r.zip, m.buildPluginZip().zip)).not.toBe(0);
    // 제출 엄격 검사에서 남는 것은 시연 영상 주소뿐(대표자 준비)
    expect(m.checkSubmission(dir, m.NEXT_DIR)).toEqual([expect.stringContaining('demo_recording_url')]);
  });
});
