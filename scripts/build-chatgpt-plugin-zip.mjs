#!/usr/bin/env node
// ChatGPT 플러그인 제출 ZIP 을 만든다(WO-O4O-RETAIL-CHATGPT-PLUGIN-V2 W4-5).
//   node scripts/build-chatgpt-plugin-zip.mjs [--out dist/o4o-retail-plugin.zip] [--submit] [--next]
// - --next: 공통 17개 판(integrations/chatgpt-plugin-17 의 파일이 우선, 없는 파일은 지금 심사본 폴더). 전환 준비용.
// - --submit: 실제 제출 직전 엄격 검사(시연 영상 주소·번역 길이·defaultPrompt '@'·임시 문구·ChatGPT 동의 범위).
// - 넣는 파일은 아래 목록으로 고정한다. 폴더에 목록 밖 파일이 있으면 실패한다(README 제외).
// - 자격증명처럼 보이는 문자열(비밀번호·토큰·키·심사 계정 칸 등)이 있으면 실패한다.
// - 만든 ZIP 은 커밋하지 않는다(dist/ 와 o4o-retail-plugin.zip 은 .gitignore).
import { deflateRawSync, crc32 } from 'node:zlib';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PLUGIN_DIR = join(root, 'integrations/chatgpt-plugin');
export const PLUGIN_FILES = ['plugin.json', 'mcp.json', 'assets/logo.png', 'skills/o4o-retail-start/SKILL.md'];
/** 공통 20개 후보판(2.0.0)에서 바뀌는 파일만 담은 폴더(폴더 이름은 그대로). 모든 외부 AI 연결에 공통 17 + PC 3(대표자 결정 2026-12-19), #45 검증 후보 */
export const NEXT_DIR = join(root, 'integrations/chatgpt-plugin-17');
/** overlay 에 있으면 그 파일, 없으면 dir 의 파일 */
const pathOf = (dir, overlay, f) => (overlay && listFiles(overlay).includes(f) ? join(overlay, f) : join(dir, f));
const IGNORED = new Set(['README.md']);

/** 제출 파일에 있으면 안 되는 문자열 */
export const FORBIDDEN = [
  /password|passwd|비밀번호|암호/i,
  /test_credentials|reviewer_instructions/i,
  /client_secret|api[_-]?key|secret[_-]?key|access[_-]?token|refresh[_-]?token/i,
  /\bsk-[A-Za-z0-9_-]{16,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bBearer\s+[A-Za-z0-9._-]{16,}/,
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/,
];

function listFiles(dir) {
  return readdirSync(dir, { recursive: true })
    .map(String)
    .filter((f) => statSync(join(dir, f)).isFile())
    .map((f) => f.split('\\').join('/'))
    .sort();
}

/** 넣을 파일을 검사한다. 문제가 있으면 목록을 돌려준다(빈 목록이면 통과). */
export function checkPluginFiles(dir = PLUGIN_DIR, overlay = undefined) {
  const problems = [];
  const extra = overlay ? listFiles(overlay).filter((f) => !IGNORED.has(f)) : [];
  const present = [...new Set([...listFiles(dir).filter((f) => !IGNORED.has(f)), ...extra])];
  for (const f of present) if (!PLUGIN_FILES.includes(f)) problems.push(`목록 밖 파일: ${f}`);
  for (const f of PLUGIN_FILES) {
    if (!present.includes(f)) {
      problems.push(`빠진 파일: ${f}`);
      continue;
    }
    if (f.endsWith('.png')) continue;
    const text = readFileSync(pathOf(dir, overlay, f), 'utf8');
    for (const re of FORBIDDEN) if (re.test(text)) problems.push(`${f}: 자격증명처럼 보이는 문자열(${re.source})`);
    if (f.endsWith('.json')) {
      try {
        JSON.parse(text);
      } catch {
        problems.push(`${f}: JSON 형식 오류`);
      }
    }
  }
  return problems;
}

/** 압축(deflate) ZIP 한 개를 만든다. 시각은 고정해 같은 입력이면 같은 파일이 나온다. */
export function zipFiles(entries) {
  const local = [];
  const central = [];
  let offset = 0;
  const DOS_TIME = 0;
  const DOS_DATE = (2026 - 1980) << 9 | 1 << 5 | 1;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const packed = deflateRawSync(data);
    const crc = crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x0800, 6); // 이름 UTF-8
    head.writeUInt16LE(8, 8);
    head.writeUInt16LE(DOS_TIME, 10);
    head.writeUInt16LE(DOS_DATE, 12);
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(packed.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(nameBuf.length, 26);
    head.writeUInt16LE(0, 28);
    local.push(head, nameBuf, packed);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(20, 4);
    dir.writeUInt16LE(20, 6);
    dir.writeUInt16LE(0x0800, 8);
    dir.writeUInt16LE(8, 10);
    dir.writeUInt16LE(DOS_TIME, 12);
    dir.writeUInt16LE(DOS_DATE, 14);
    dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(packed.length, 20);
    dir.writeUInt32LE(data.length, 24);
    dir.writeUInt16LE(nameBuf.length, 28);
    dir.writeUInt32LE(offset, 42);
    central.push(dir, nameBuf);
    offset += head.length + nameBuf.length + packed.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, centralBuf, end]);
}

/** 지금 심사본(55개, legacy)의 ChatGPT 연결에 쓰지 않는 동의 범위(범용 PC 도구는 그 묶음에서 뺐다, R1-6). 20개 후보판(overlay)은 PC 3개가 pc:use 를 쓴다(동의 화면에서 선택) */
export const CHATGPT_EXCLUDED_SCOPES = ['pc:use'];
const SUBTITLE_MAX = 30;
const DESCRIPTION_MAX = 4000;

/**
 * 제출용 엄격 검사(--submit, R1-13). 평소 ZIP 은 만들 수 있게 두고, 실제 제출 직전에만 막는다.
 * - review.demo_recording_url: https 영상 주소 필수(대표자 준비)
 * - 번역: subtitle 30자, description 4000자 이하, 비어 있지 않음
 * - defaultPrompt: '@' 금지(ChatGPT 가 다른 앱 호출로 읽는다)
 * - 임시 문구(TODO·TBD·placeholder·임시·작성 중) 금지
 * - 지금 심사본(overlay 없음): mcp.json baseScopes 에 그 묶음에서 쓰지 않는 범위가 없어야 한다
 */
export function checkSubmission(dir = PLUGIN_DIR, overlay = undefined) {
  const problems = [];
  let plugin;
  let mcp;
  try {
    plugin = JSON.parse(readFileSync(pathOf(dir, overlay, 'plugin.json'), 'utf8'));
    mcp = JSON.parse(readFileSync(pathOf(dir, overlay, 'mcp.json'), 'utf8'));
  } catch {
    return ['plugin.json·mcp.json 을 읽을 수 없습니다'];
  }
  const o = plugin?.extensions?.['com.openai'] ?? {};
  const video = o.review?.demo_recording_url;
  if (typeof video !== 'string' || !/^https:\/\/\S+$/.test(video)) problems.push('review.demo_recording_url: 시연 영상 https 주소가 필요합니다(대표자 준비)');
  for (const [lang, t] of Object.entries(o.publication?.translations ?? {})) {
    if (!t?.subtitle || t.subtitle.length > SUBTITLE_MAX) problems.push(`translations.${lang}.subtitle: 1~${SUBTITLE_MAX}자여야 합니다`);
    if (!t?.description || t.description.length > DESCRIPTION_MAX) problems.push(`translations.${lang}.description: 1~${DESCRIPTION_MAX}자여야 합니다`);
  }
  for (const p of o.interface?.defaultPrompt ?? []) if (p.includes('@')) problems.push(`defaultPrompt 에 '@' 가 있습니다: ${p}`);
  const text = JSON.stringify(plugin);
  if (/\b(TODO|TBD|placeholder)\b|임시 문구|작성 중/i.test(text)) problems.push('plugin.json 에 임시 문구가 남아 있습니다');
  if (!o.publication?.release_notes) problems.push('publication.release_notes 가 비어 있습니다');
  const onboarding = o.onboardingSkill;
  if (onboarding !== undefined && !(typeof onboarding === 'string' && onboarding.startsWith('./') && PLUGIN_FILES.includes(onboarding.slice(2)))) {
    problems.push(`onboardingSkill 은 묶음에 든 SKILL.md 의 ./ 상대 경로여야 합니다: ${onboarding}`);
  }
  const scopes = mcp?.mcpServers?.['o4o-retail']?.extensions?.['com.openai']?.auth?.baseScopes ?? [];
  if (!overlay) for (const sc of CHATGPT_EXCLUDED_SCOPES) if (scopes.includes(sc)) problems.push(`mcp.json baseScopes 에 ChatGPT 에서 쓰지 않는 범위가 있습니다: ${sc}`);
  return problems;
}

export function buildPluginZip({ dir = PLUGIN_DIR, overlay = undefined, out, submit = false } = {}) {
  const problems = [...checkPluginFiles(dir, overlay), ...(submit ? checkSubmission(dir, overlay) : [])];
  if (problems.length) throw new Error(`제출 ZIP 을 만들 수 없습니다:\n- ${problems.join('\n- ')}`);
  const zip = zipFiles(PLUGIN_FILES.map((name) => ({ name, data: readFileSync(pathOf(dir, overlay, name)) })));
  if (out) {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, zip);
  }
  return { files: [...PLUGIN_FILES], bytes: zip.length, zip };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf('--out');
  const out = resolve(at > 0 ? process.argv[at + 1] : join(root, 'dist/o4o-retail-plugin.zip'));
  try {
    const r = buildPluginZip({ out, submit: process.argv.includes('--submit'), overlay: process.argv.includes('--next') ? NEXT_DIR : undefined });
    console.log(`만듦: ${relative(root, out)} (${r.bytes} bytes)\n${r.files.map((f) => `  ${f}`).join('\n')}`);
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
