#!/usr/bin/env node
/*
 * O4O Retail 매장 PC 연결 프로그램 (약국 O4O local-agent 방식 계승, 단순화).
 *
 * - 업무는 바깥으로만 접속해 받는다(HTTPS 폴링). 이 PC 연결 창구(local.mjs)만 127.0.0.1 에 열어 같은 PC 의 웹 화면이
 *   설치를 확인하고 연결 코드를 건네게 한다(사람이 코드를 입력하지 않아도 됨).
 * - 화면에서 받은 일회용 연결 코드(2분)로 PC 자격증명을 받는다. 자격증명은 이 PC 의 사용자 폴더에만 둔다(권한 600).
 * - 한 PC 가 O4O Retail·retailtok 에 함께 연결될 수 있다: 서버마다 연결을 하나씩 두고 함께 폴링한다
 *   (다른 서비스를 연결해도 앞의 연결을 덮지 않음).
 * - 서버·AI 는 정해진 업무 종류만 요청할 수 있다. 폴더는 이 PC 에서 사용자가 등록한 별칭으로만 가리킨다.
 *   서버가 경로·명령줄·인자를 보내지 못한다. 프로그램을 실행하는 업무는 없다.
 * - 웹 열기는 서버에서 사람이 확인한 업무만 내려온다.
 * - 창 조작(Windows): 사용자가 실행해 둔 프로그램(작업표시줄에 보이는 창, 최소화 포함)에서 이름으로 찾는다. 미리 등록하지 않는다.
 *   같은 프로그램 창이 여럿이면 멈추고 사용자에게 고르게 한다(창 id). 창 제목은 그때만 40자로 줄여 보내고, 화면 내용은 보내지 않는다.
 *   요청 1건 = 창 하나 안에서 왼쪽 클릭 1회 · 한 줄 입력 · ENTER/TAB/ESC 1회.
 * - 화면 요소 인식(Windows UI Automation): 창 안의 버튼·메뉴·탭·입력칸 같은 조작 요소의 종류·이름·자동화 ID 만 읽고,
 *   이름/ID 로 하나를 골라 누르거나 입력칸에 한 줄을 넣는다. 표·목록 내용, 입력칸의 값, 비밀번호 칸은 읽지 않는다.
 *   대화상자·로그인/비밀번호 창이 있으면 멈추고 사람에게 넘긴다. PowerShell 은 저장소에 있는 스크립트(windows/*.ps1)만
 *   -File 로 실행하고, 값은 환경변수로만 넘긴다(명령줄 조립·셸 없음).
 *
 * 사용법:
 *   node agent.mjs pair --code ABCD2345 [--server https://o4o-retail.co.kr] [--name "카운터 PC"]
 *                                    서버를 안 주면 O4O Retail·retailtok 에 차례로 맞춰 본다
 *   node agent.mjs folder add 거래처엑셀 "C:\\Users\\me\\Documents\\거래처"
 *   node agent.mjs status
 *   node agent.mjs run
 *   node agent.mjs update            서버가 알려 준 새 판을 지금 받아 두기(고정 공개키 서명·sha256 확인, Windows 설치본)
 *   node agent.mjs auto-update on|off  자동 업데이트(기본 켬): 업무가 조용할 때 새 판을 받아 다시 시작, 문제면 이전 판으로
 *   node agent.mjs launch-plan       실행기가 띄울 판(한 줄 JSON) — launcher.ps1 이 쓴다
 *
 * 설치·자동 시작(Windows): 설치.cmd(windows/install.ps1) — Node.js 를 함께 넣은 판을 사용자 폴더에 풀고,
 * 연결 코드로 연결한 뒤, 로그인할 때 실행기(launcher.ps1)를 띄우는 예약 작업을 등록한다. 따로 설치할 것이 없다.
 */
import { execFile } from 'node:child_process';
import { createHash, createPublicKey, verify as verifySignature } from 'node:crypto';
import { mkdir, readFile, readdir, realpath, rename, rm, stat, writeFile, chmod } from 'node:fs/promises';
import { homedir, hostname, platform as osPlatform, release, arch } from 'node:os';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SERVICE_DOMAINS, serviceOf, startLocalWindow } from './local.mjs';

export const AGENT_VERSION = '0.6.2';
const WINDOW_TASKS = ['window.check', 'window.focus', 'window.input', 'window.elements', 'window.invoke'];
export const TASKS = ['system.info', 'files.list', 'excel.read', 'web.open', ...(process.platform === 'win32' ? WINDOW_TASKS : [])];
const ALIAS = /^[\p{L}\p{N}_-]{1,40}$/u;

export function configDir() {
  if (process.env.O4O_AGENT_HOME) return process.env.O4O_AGENT_HOME;
  if (process.platform === 'win32' && process.env.APPDATA) return join(process.env.APPDATA, 'o4o-retail-agent');
  return join(homedir(), '.o4o-retail-agent');
}
const configPath = () => join(configDir(), 'config.json');
// 0.5 까지: 서버 하나(config.server) + credential 파일. 0.6 부터: 서버마다 연결(config.connections) + credentials.json
const legacyCredentialPath = () => join(configDir(), 'credential');
const credentialsPath = () => join(configDir(), 'credentials.json');

export async function loadConfig() {
  try {
    return JSON.parse(await readFile(configPath(), 'utf8'));
  } catch {
    return { server: null, folders: {} };
  }
}
async function saveConfig(c) {
  await mkdir(configDir(), { recursive: true, mode: 0o700 });
  await writeFile(configPath(), JSON.stringify(c, null, 2));
}
async function loadCredentials() {
  try {
    return JSON.parse(await readFile(credentialsPath(), 'utf8'));
  } catch {
    return {};
  }
}
async function saveCredentials(c) {
  await mkdir(configDir(), { recursive: true, mode: 0o700 });
  await writeFile(credentialsPath(), JSON.stringify(c), { mode: 0o600 });
  await chmod(credentialsPath(), 0o600).catch(() => undefined);
}
const originOf = (server) => new URL(server).origin;

/**
 * 연결 목록(서버마다 하나, 자격증명 포함).
 * 0.5 까지의 한 서버 설정(config.server·deviceId + credential 파일)은 새 목록에 **복사만** 한다.
 * 원본은 이 판이 그 서버와 통신에 성공해 확정될 때까지 둔다(retireLegacy): 확정 전에 멈춰 실행기가 0.5 로
 * 되돌려도 0.5 가 그대로 연결을 이어 간다. 원본이 남아 있으면 그것이 그 서버의 최신 연결이다
 * (0.6 이 그 서버로 다시 연결·거절·확정하면 원본을 지우므로, 남은 원본은 되돌린 0.5 가 새로 연결한 것일 수 있다).
 */
export async function loadConnections() {
  const config = await loadConfig();
  const creds = await loadCredentials();
  if (config.server) {
    const server = originOf(config.server);
    const legacy = await readFile(legacyCredentialPath(), 'utf8').then((t) => t.trim(), () => null);
    const deviceId = config.deviceId ?? null;
    const copied = (config.connections ?? []).find((c) => c.server === server);
    if (legacy && (creds[server] !== legacy || copied?.deviceId !== deviceId)) {
      creds[server] = legacy;
      await saveCredentials(creds);
      config.connections = [...(config.connections ?? []).filter((c) => c.server !== server), { server, deviceId }];
      await saveConfig(config);
    }
  }
  return (config.connections ?? []).filter((c) => creds[c.server]).map((c) => ({ ...c, credential: creds[c.server] }));
}

/**
 * 0.5 형식 원본 지우기: 이 서버와 통신에 성공했을 때(확정 뒤)·다시 연결했을 때·서버가 거절했을 때.
 * 거절된 자격증명이 원본에서 다시 살아나지 않게 한다.
 */
export async function retireLegacy(server) {
  const config = await loadConfig();
  if (!config.server || originOf(config.server) !== server) return false;
  delete config.server;
  delete config.deviceId;
  await saveConfig(config);
  await rm(legacyCredentialPath(), { force: true });
  return true;
}

/** 서버가 자격증명을 거절하면(연결 해제 등) 그 연결만 지운다. 다른 서비스 연결은 그대로 */
export async function dropConnection(server) {
  await retireLegacy(server);
  const config = await loadConfig();
  config.connections = (config.connections ?? []).filter((c) => c.server !== server);
  await saveConfig(config);
  const creds = await loadCredentials();
  delete creds[server];
  await saveCredentials(creds);
}

const platformName = () => ({ win32: 'windows', darwin: 'macos' })[process.platform] ?? 'linux';

/** 알 수 없는 오류일 때 서버로 보내는 고정 안내(원문은 PC 기록에만) */
export const PC_TASK_FAILED_MESSAGE = 'PC 에서 업무를 처리하지 못했습니다. PC 의 연결 프로그램 기록을 확인하고 다시 요청하세요.';

class TaskError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/**
 * 등록 폴더 자체를 열 수 없을 때(지워짐·이름 바뀜·권한 없음). Node 오류 원문에는 전체 경로(Windows 사용자 이름 포함)가 들어 있어
 * 서버·외부 AI 로 보내지 않고, 폴더 별칭만 적은 안내로 바꾼다. 원문은 이 PC 화면 기록에만 남긴다.
 */
async function openFolder(folderAlias, fn) {
  try {
    return await fn();
  } catch (e) {
    console.error(`[폴더 '${folderAlias}' 열기 실패] ${e?.message ?? e}`);
    throw new TaskError('PC_FOLDER_UNAVAILABLE', `'${folderAlias}' 폴더를 열 수 없습니다. PC 에서 폴더가 있는지, 이름이 바뀌지 않았는지 확인하고 필요하면 연결 프로그램에서 폴더를 다시 등록하세요.`);
  }
}

/** 등록 폴더 안의 파일만. 하위·상위 경로와 링크로 빠져나가는 것을 막는다 */
async function fileInFolder(config, folderAlias, file) {
  const folder = config.folders?.[folderAlias];
  if (!folder) throw new TaskError('PC_FOLDER_UNKNOWN', `이 PC 에 '${folderAlias}' 폴더가 등록되어 있지 않습니다.`);
  if (!file || basename(file) !== file || file === '.' || file === '..') throw new TaskError('PC_FILE_NAME', '파일 이름만 받을 수 있습니다.');
  const base = await openFolder(folderAlias, () => realpath(folder));
  let full;
  try {
    full = await realpath(join(base, file));
  } catch {
    throw new TaskError('PC_FILE_NOT_FOUND', `'${file}' 파일이 없습니다.`);
  }
  if (dirname(full) !== base) throw new TaskError('PC_FILE_OUTSIDE', '등록한 폴더 밖의 파일입니다.');
  return full;
}

function cell(v) {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (v === null || v === undefined) return '';
  return typeof v === 'number' || typeof v === 'boolean' ? v : String(v);
}

async function readCsv(full) {
  const buf = await readFile(full);
  let text = new TextDecoder('utf-8').decode(buf);
  // 국내 프로그램이 내보낸 CSV 는 CP949 가 많다
  if (text.includes('\uFFFD')) text = new TextDecoder('euc-kr').decode(buf);
  const Papa = (await import('papaparse')).default;
  return Papa.parse(text.replace(/^\uFEFF/, ''), { skipEmptyLines: true }).data;
}

// ── 창 조작 (Windows) ─────────────────────────────

const ELEMENT_ERRORS = {
  PC_ELEMENT_NOT_FOUND: '그 이름(또는 자동화 ID)의 요소를 창에서 찾지 못했습니다. ‘창 요소 보기’로 이름을 확인하세요.',
  PC_ELEMENT_AMBIGUOUS: '같은 이름의 요소가 여러 개라 어느 것인지 정할 수 없습니다. 종류(type)나 자동화 ID 로 좁혀 주세요.',
  PC_ELEMENT_SENSITIVE: '비밀번호 칸은 다루지 않습니다. 사람이 직접 입력하세요.',
  PC_ELEMENT_DISABLED: '그 요소가 지금 눌리지 않는 상태입니다.',
  PC_ELEMENT_NOT_EDITABLE: '그 요소에는 글자를 넣을 수 없습니다.',
  PC_ELEMENT_NOT_INVOKABLE: '그 요소는 누를 수 있는 종류가 아닙니다.',
  PC_WINDOW_NOT_FOREGROUND: '실행 직전에 다른 창이 앞으로 와서 멈췄습니다.',
};

const SENSITIVE_TITLE = /로그인|비밀번호|암호|인증|password|passcode|log ?in|sign ?in|otp|verification/i;

function powershell(script, env = {}, timeout = 20000) {
  const file = join(dirname(fileURLToPath(import.meta.url)), 'windows', script);
  return new Promise((ok, fail) =>
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file],
      { timeout, windowsHide: true, env: { ...process.env, ...env } },
      (e, stdout) => {
        if (e) return fail(new TaskError('PC_WINDOW_SCRIPT', 'Windows 창 조작 도구를 실행하지 못했습니다.'));
        try {
          ok(JSON.parse(stdout.trim().split('\n').pop() || 'null'));
        } catch {
          fail(new TaskError('PC_WINDOW_SCRIPT', 'Windows 창 조작 결과를 읽지 못했습니다.'));
        }
      },
    ),
  );
}

/** 기본 창 도구: PowerShell 스크립트. 시험에서는 가짜로 바꾼다 */
export const windowsBridge = {
  async list() {
    const r = await powershell('list.ps1');
    return Array.isArray(r) ? r : r ? [r] : [];
  },
  activate: (hwnd) => powershell('activate.ps1', { O4O_HWND: String(hwnd) }),
  input: (hwnd, a) =>
    powershell('input.ps1', { O4O_HWND: String(hwnd), O4O_ACTION: a.action, O4O_X: String(a.x ?? ''), O4O_Y: String(a.y ?? ''), O4O_TEXT: a.text ?? '', O4O_KEY: a.key ?? '' }),
  elements: (hwnd) => powershell('elements.ps1', { O4O_HWND: String(hwnd) }),
  invoke: (hwnd, e) =>
    powershell('invoke.ps1', {
      O4O_HWND: String(hwnd),
      O4O_ELEMENT_NAME: e.name ?? '',
      O4O_AUTOMATION_ID: e.automationId ?? '',
      O4O_ELEMENT_TYPE: e.type ?? '',
      O4O_ELEMENT_ACTION: e.action,
      O4O_TEXT: e.text ?? '',
    }),
};

// 사용자가 실행해 둔 프로그램(작업표시줄에 보이는 창)에서 대상을 찾는다. 프로그램을 미리 등록하지 않고, 실행하지 않는다.
const norm = (v) => String(v ?? '').toLowerCase().replace(/\.exe$/, '').replace(/\s+/g, '');
/** 같은 프로그램 창이 여러 개일 때 고르기용 짧은 제목(로그인 창은 제목 대신 표시만). 저장하지 않는 값이다 */
const shortTitle = (t) => (SENSITIVE_TITLE.test(t ?? '') ? '(로그인·인증 창)' : String(t ?? '').slice(0, 40));

/** 창 목록 → 실행 중인 프로그램 묶음(프로세스 이름 기준). wins 는 이 PC 안에서만 쓰는 값 */
function runningPrograms(all) {
  const groups = new Map();
  // taskbar 표시가 없는 옛 목록(시험용 가짜 포함)은 소유 창이 아니고 제목이 있는 창을 작업표시줄 창으로 본다
  for (const w of all.filter((x) => (x.taskbar ?? (!x.owned && !!x.title)))) {
    const key = norm(w.process) || `pid${w.pid}`;
    if (!groups.has(key)) groups.set(key, { program: String(w.label || w.process || '이름 없음').slice(0, 80), process: String(w.process ?? ''), wins: [] });
    groups.get(key).wins.push(w);
  }
  return [...groups.values()];
}

/** 서버로 보내는 모양: 프로그램 이름·창 id·최소화·앞에 있음. 창이 여럿일 때만 짧은 제목 */
const programView = (g) => ({
  program: g.program,
  process: g.process,
  windows: g.wins.map((w) => ({ window: String(w.hwnd), minimized: !!w.minimized, foreground: !!w.foreground, ...(g.wins.length > 1 ? { title: shortTitle(w.title) } : {}) })),
});

/** 이름으로 찾기: 프로세스 이름·프로그램 설명이 같으면 그것만, 아니면 포함하는 것 */
function matchPrograms(groups, query) {
  const q = norm(query);
  if (!q) return groups;
  const exact = groups.filter((g) => norm(g.process) === q || norm(g.program) === q);
  if (exact.length) return exact;
  return groups.filter((g) => norm(g.process).includes(q) || norm(g.program).includes(q));
}

async function currentWindows(win, input) {
  const until = Date.now() + Math.min(Number(input.waitSeconds) || 0, 30) * 1000;
  for (;;) {
    const all = await win.list();
    const groups = runningPrograms(all);
    const matched = input.program ? matchPrograms(groups, input.program) : groups;
    // waitSeconds: 사용자가 프로그램을 막 실행했을 때 창이 뜨기를 기다린다
    if (!input.program || matched.length || Date.now() >= until) return { all, groups, matched };
    await new Promise((r) => setTimeout(r, 1000));
  }
}

const notRunning = (name, groups) =>
  new TaskError(
    'PC_PROGRAM_NOT_RUNNING',
    `'${name}' 프로그램이 실행 중이 아닙니다. 사용자가 PC 에서 직접 실행한 뒤 다시 요청하세요(AI 는 프로그램을 실행하지 않습니다). 지금 실행 중: ${groups.map((g) => g.program).join(', ') || '없음'}`,
  );

/** 작업할 창 하나를 정한다. 여러 개면 멈추고 사용자에게 고르게 한다(다른 창을 닫으라고 하지 않는다) */
function pickWindow(input, found) {
  const name = String(input.program ?? '');
  if (input.window) {
    const w = found.matched.flatMap((g) => g.wins.map((x) => ({ ...x, group: g }))).find((x) => String(x.hwnd) === String(input.window));
    if (!w) throw new TaskError('PC_WINDOW_NOT_FOUND', `고른 창이 닫혔거나 '${name}' 프로그램의 창이 아닙니다. 실행 중인 프로그램을 다시 확인(window.check)한 뒤 창을 다시 고르세요.`);
    return w;
  }
  if (!found.matched.length) throw notRunning(name, found.groups);
  if (found.matched.length > 1)
    throw new TaskError('PC_PROGRAM_AMBIGUOUS', `'${name}' 에 맞는 프로그램이 여러 개입니다(${found.matched.map((g) => g.program).join(', ')}). 사용자에게 어느 프로그램인지 물어 정확한 이름이나 창(window)으로 다시 요청하세요.`);
  const g = found.matched[0];
  if (g.wins.length > 1)
    throw new TaskError('PC_WINDOW_AMBIGUOUS', `'${g.program}' 창이 ${g.wins.length}개입니다. window.check 로 창 목록을 보여 주고 사용자가 고른 창의 window 값을 넣어 다시 요청하세요.`);
  return { ...g.wins[0], group: g };
}

function needsPerson(target, all) {
  if (all.some((w) => w.owned && w.pid === target.pid)) return `'${target.group.program}' 프로그램에 대화상자가 떠 있습니다. 사람이 직접 확인·닫은 뒤 다시 실행하세요.`;
  if (SENSITIVE_TITLE.test(target.title ?? '')) return `'${target.group.program}' 창이 로그인·비밀번호 화면으로 보입니다. 로그인은 사람이 직접 하세요.`;
  return null;
}

async function windowTask(kind, input, win) {
  if (process.platform !== 'win32' && win === windowsBridge) throw new TaskError('PC_PLATFORM_UNSUPPORTED', '창 조작은 Windows PC 에서만 됩니다.');
  const found = await currentWindows(win, input);
  if (kind === 'window.check') {
    // 프로그램 없이: 지금 실행 중인 프로그램 목록. 있으면: 맞는 프로그램과 창(없으면 실행 중 목록을 함께)
    if (!input.program) return { running: found.groups.map(programView), total: found.groups.length };
    if (!found.matched.length) return { program: input.program, found: false, running: found.groups.map(programView) };
    const pids = new Set(found.matched.flatMap((g) => g.wins.map((w) => w.pid)));
    return {
      program: input.program,
      found: true,
      matches: found.matched.map(programView),
      dialogOpen: found.all.some((w) => w.owned && pids.has(w.pid)),
    };
  }
  const target = pickWindow(input, found);
  const who = { program: target.group.program, window: String(target.hwnd) };
  if (kind === 'window.elements') {
    const r = await win.elements(target.hwnd);
    if (r?.error) throw new TaskError(r.error, r.error === 'PC_WINDOW_NOT_FOUND' ? '창이 닫혔습니다. 실행 중인 프로그램을 다시 확인하세요.' : '창 안의 요소를 읽지 못했습니다.');
    const list = (r?.elements ?? []).filter((e) => !input.type || e.type === input.type);
    // 비밀번호 칸은 이름을 비우고, 이름이 민감해 보이는 요소도 이름을 보내지 않는다
    const elements = list.map((e) => ({ type: e.type, name: e.password || SENSITIVE_TITLE.test(e.name ?? '') ? '' : String(e.name ?? '').slice(0, 60), automationId: String(e.automationId ?? '').slice(0, 80), enabled: !!e.enabled, ...(e.password ? { password: true } : {}) }));
    return { ...who, elements, total: elements.length };
  }
  if (kind === 'window.focus') {
    const r = await win.activate(target.hwnd);
    if (r?.error) throw new TaskError(r.error, r.error === 'PC_WINDOW_NOT_FOUND' ? '창이 닫혔습니다. 실행 중인 프로그램을 다시 확인하세요.' : '창을 앞으로 가져오지 못했습니다.');
    if (!r?.foreground) throw new TaskError('PC_WINDOW_NOT_FOREGROUND', 'Windows 가 창을 앞으로 가져오지 못하게 했습니다. 작업 표시줄에서 창을 한 번 눌러 주세요.');
    return { ...who, activated: true, restored: !!target.minimized };
  }
  // 입력·요소 조작: 대화상자·로그인 창이면 멈추고, 그 창이 앞에 있어야 한다(다른 창으로 바뀌었으면 멈춘다)
  const stop = needsPerson(target, found.all);
  if (stop) throw new TaskError('PC_USER_ACTION_REQUIRED', stop);
  if (!target.foreground) throw new TaskError('PC_WINDOW_NOT_FOREGROUND', `'${target.group.program}' 창이 앞에 있지 않습니다(다른 창으로 바뀌었거나 최소화됨). '창 앞으로' 단계를 먼저 실행하세요.`);
  if (kind === 'window.invoke') {
    if (!input.name && !input.automationId) throw new TaskError('PC_ELEMENT_TARGET', '요소 이름(name) 또는 자동화 ID(automationId) 가 필요합니다.');
    if (input.action === 'set' && (!input.text || String(input.text).length > 500 || /[\u0000-\u001f\u007f]/.test(input.text))) throw new TaskError('PC_INPUT_TEXT', '한 줄 글자(500자 이내)만 입력합니다.');
    const r = await win.invoke(target.hwnd, { name: input.name, automationId: input.automationId, type: input.type, action: input.action === 'set' ? 'set' : 'invoke', text: input.text });
    if (r?.error) throw new TaskError(r.error, ELEMENT_ERRORS[r.error] ?? '요소를 조작하지 못했습니다.');
    return { ...who, done: r?.done ?? input.action, type: r?.type ?? null, ...(input.action === 'set' ? { typedLength: String(input.text).length } : {}) };
  }
  // window.input
  const action =
    input.action === 'click'
      ? { action: 'click', x: Number(input.x), y: Number(input.y) }
      : input.action === 'type'
        ? { action: 'type', text: String(input.text ?? '') }
        : { action: 'key', key: String(input.key ?? '') };
  if (action.action === 'click' && !(action.x >= 0 && action.x <= 1 && action.y >= 0 && action.y <= 1)) throw new TaskError('PC_INPUT_OUT_OF_BOUNDS', '클릭 위치는 창 안 0~1 사이로 줍니다.');
  if (action.action === 'type' && (!action.text || action.text.length > 500 || /[\u0000-\u001f\u007f]/.test(action.text))) throw new TaskError('PC_INPUT_TEXT', '한 줄 글자(500자 이내)만 입력합니다.');
  if (action.action === 'key' && !['ENTER', 'TAB', 'ESC'].includes(action.key)) throw new TaskError('PC_INPUT_KEY', 'ENTER·TAB·ESC 만 누를 수 있습니다.');
  const r = await win.input(target.hwnd, action);
  if (r?.error) throw new TaskError(r.error, r.error === 'PC_WINDOW_NOT_FOREGROUND' ? '입력 직전에 다른 창이 앞으로 와서 멈췄습니다.' : '입력하지 못했습니다.');
  // 입력한 글자 본문은 결과로 돌려보내지 않는다
  return { ...who, done: action.action, ...(action.action === 'type' ? { typedLength: action.text.length } : {}), ...(action.action === 'key' ? { key: action.key } : {}) };
}

export async function runTask(config, kind, input, deps = {}) {
  if (WINDOW_TASKS.includes(kind)) return windowTask(kind, input, deps.windows ?? windowsBridge);
  switch (kind) {
    case 'system.info':
      return {
        agentVersion: AGENT_VERSION,
        platform: platformName(),
        osRelease: release(),
        arch: arch(),
        node: process.version,
        folders: Object.keys(config.folders ?? {}),
        tasks: TASKS,
      };
    case 'files.list': {
      const folder = config.folders?.[input.folder];
      if (!folder) throw new TaskError('PC_FOLDER_UNKNOWN', `이 PC 에 '${input.folder}' 폴더가 등록되어 있지 않습니다.`);
      const entries = await openFolder(input.folder, () => readdir(folder, { withFileTypes: true }));
      const files = [];
      for (const e of entries) {
        if (!e.isFile()) continue;
        if (input.extension && extname(e.name).toLowerCase() !== `.${input.extension}`) continue;
        const s = await stat(join(folder, e.name));
        files.push({ name: e.name, size: s.size, modifiedAt: s.mtime.toISOString() });
      }
      files.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
      return { folder: input.folder, files: files.slice(0, 500), total: files.length };
    }
    case 'excel.read': {
      const full = await fileInFolder(config, input.folder, input.file);
      const ext = extname(full).toLowerCase();
      const maxRows = Math.min(Number(input.maxRows ?? 500), 2000);
      let data;
      if (ext === '.csv' || ext === '.txt') data = await readCsv(full);
      else if (ext === '.xlsx') {
        const { readSheet } = await import('read-excel-file/node');
        try {
          data = await readSheet(full, input.sheet ?? 1);
        } catch (e) {
          throw new TaskError('PC_EXCEL_READ', `엑셀을 읽지 못했습니다: ${String(e.message).slice(0, 120)}`);
        }
      } else throw new TaskError('PC_FORMAT_UNSUPPORTED', `${ext} 형식은 읽지 못합니다. 엑셀에서 xlsx 또는 csv 로 다시 저장하세요.`);
      const rows = data.map((r) => r.map(cell));
      // 고친 때: 서버가 '이번 절차에서 새로 내보낸 파일인지' 판단한다
      const modifiedAt = (await stat(full)).mtime.toISOString();
      return { file: input.file, modifiedAt, header: rows[0] ?? [], rows: rows.slice(1, maxRows + 1), totalRows: Math.max(rows.length - 1, 0), truncated: rows.length - 1 > maxRows };
    }
    case 'web.open': {
      const url = new URL(input.url);
      if (url.protocol !== 'https:') throw new TaskError('PC_URL', 'https 주소만 엽니다.');
      const [cmd, args] =
        process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url.href]] : process.platform === 'darwin' ? ['open', [url.href]] : ['xdg-open', [url.href]];
      await new Promise((ok, fail) => execFile(cmd, args, { timeout: 15000 }, (e) => (e ? fail(new TaskError('PC_OPEN_FAILED', '브라우저를 열지 못했습니다.')) : ok())));
      return { opened: url.origin };
    }
    default:
      throw new TaskError('PC_TASK_UNKNOWN', `이 연결 프로그램 버전은 '${kind}' 업무를 모릅니다. 연결 프로그램을 업데이트하세요.`);
  }
}

// ── 업데이트 ─────────────────────────────

/** a < b (x.y.z) */
export function isOlder(a, b) {
  const x = String(a).split('.').map(Number);
  const y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0);
  return false;
}

/**
 * 배포판 서명 공개키(Ed25519, SPKI DER 를 base64 로). 이 파일에 고정한다 — 서버가 알려 주는 값은 믿지 않는다.
 * 비어 있으면 자동·수동 업데이트를 하지 않는다(설치 파일을 새로 받아 설치).
 * 키 만들기: `node scripts/keygen.mjs <비밀키 저장 경로(저장소 밖)>` 가 출력하는 공개키를 여기에 넣는다.
 * 키를 바꿀 때는 새 키를 먼저 추가한 판을 배포한 뒤 옛 키를 뺀다.
 */
export const RELEASE_PUBLIC_KEYS = [
  // 대표자 키(2026-12-15). 비밀키는 대표자 PC·USB 와 GitHub 환경 pc-agent-release 비밀값에만 있다.
  'MCowBQYDK2VwAyEAbf3wsgpV9IU+a9kc2hGzUzwPAgQCtTuqRbZMO0RIWT0=',
];

/** 서명 대상: 버전과 sha256 을 함께 묶어, 옛 판을 새 버전으로 바꿔 내미는 것도 막는다 */
export const releaseMessage = (version, sha256) => Buffer.from(`o4o-pc-agent:${version}:${sha256}`, 'utf8');

export function signatureValid(update, keys = RELEASE_PUBLIC_KEYS) {
  if (!update?.signature || !keys.length) return false;
  const sig = Buffer.from(String(update.signature), 'base64');
  const msg = releaseMessage(update.latestVersion, update.sha256);
  return keys.some((k) => {
    try {
      return verifySignature(null, msg, createPublicKey({ key: Buffer.from(k, 'base64'), format: 'der', type: 'spki' }), sig);
    } catch {
      return false;
    }
  });
}

/**
 * 배포판을 내려받아 확인한다: ① 이 프로그램에 고정한 공개키로 (버전·sha256) 서명 확인 ② https ③ 내려받은 파일 sha256 일치.
 * 서버·저장소 설정이 침해되어도 서명 비밀키 없이는 매장 PC 에 코드를 넣을 수 없게 한다.
 */
const DOWNLOAD_TIMEOUT_MS = 15 * 60 * 1000;
const DOWNLOAD_ATTEMPTS = 2;
export async function downloadVerified(update, fetchImpl = fetch, keys = RELEASE_PUBLIC_KEYS) {
  if (!update?.downloadUrl || !update?.sha256) throw new Error('서버에 업데이트 내려받기 정보(주소·sha256)가 없습니다. 설치 파일을 새로 받아 설치하세요.');
  if (!keys.length) throw new Error('이 판에는 배포판 서명 공개키가 없어 업데이트할 수 없습니다. 설치 파일을 새로 받아 설치하세요.');
  if (!signatureValid(update, keys)) throw new Error('배포판 서명이 맞지 않아 업데이트를 멈췄습니다.');
  const url = new URL(update.downloadUrl);
  if (url.protocol !== 'https:') throw new Error('https 주소에서만 내려받습니다.');
  // 느린 매장 회선(35MB)도 받도록 넉넉히 기다리고, 끊김·서버 오류는 한 번 더 받는다. 서명·sha256 오류는 다시 받지 않는다.
  let buf;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
      if (!res.ok) throw Object.assign(new Error(`내려받지 못했습니다 (HTTP ${res.status}).`), { retry: res.status >= 500 });
      buf = Buffer.from(await res.arrayBuffer());
      break;
    } catch (e) {
      if (attempt >= DOWNLOAD_ATTEMPTS || e?.retry === false) throw e;
    }
  }
  const digest = createHash('sha256').update(buf).digest('hex');
  if (digest !== update.sha256) throw new Error('내려받은 파일의 sha256 이 맞지 않아 업데이트를 멈췄습니다.');
  return buf;
}

/*
 * 설치 구조(0.5.0~): %LOCALAPPDATA%\O4ORetailAgent\
 *   launcher.ps1                 로그인 때 예약 작업이 띄우는 실행기(끝나면 다시 띄운다)
 *   state.json                   { current, previous, pending, attempts, failed }
 *   versions\<판>\               agent.mjs · windows\ · node_modules\ · node\node.exe(함께 배포)
 * 업데이트는 새 판을 versions\<새 판> 에 따로 풀고(실행 중인 파일을 덮어쓰지 않는다) pending 으로 적은 뒤 종료(코드 3)한다.
 * 실행기는 바로 새 판을 띄우고, 새 판이 서버와 처음 통신에 성공하면 current 로 확정한다.
 * 새 판이 3번 안에 확정되지 못하면 이전 판으로 되돌리고 실패를 남긴다(서버·화면에 보인다).
 */
export const UPDATE_EXIT_CODE = 3;
export const PENDING_ATTEMPTS = 3;
const UPDATE_RETRY_MS = 6 * 60 * 60 * 1000;
/** 마지막 업무 뒤 이만큼 조용할 때만 업데이트한다(업무 중 끊김 방지) */
export const UPDATE_QUIET_MS = 3 * 60 * 1000;
const VERSION_RE = /^\d+\.\d+\.\d+$/;

/** 이 프로그램이 versions\<판>\ 안에 있으면 설치 루트, 아니면 null(개발·옛 설치) */
export function installRoot(agentDir = dirname(fileURLToPath(import.meta.url))) {
  return basename(dirname(agentDir)) === 'versions' && VERSION_RE.test(basename(agentDir)) ? dirname(dirname(agentDir)) : null;
}

const statePath = (root) => join(root, 'state.json');
export async function readState(root) {
  try {
    const s = JSON.parse(await readFile(statePath(root), 'utf8'));
    return { current: s.current ?? null, previous: s.previous ?? null, pending: s.pending ?? null, attempts: Number(s.attempts) || 0, failed: s.failed ?? null };
  } catch {
    return { current: null, previous: null, pending: null, attempts: 0, failed: null };
  }
}
export async function writeState(root, s) {
  const tmp = `${statePath(root)}.tmp`;
  await writeFile(tmp, JSON.stringify(s, null, 2));
  await rename(tmp, statePath(root));
}
const versionReady = async (root, v) => !!v && VERSION_RE.test(v) && (await stat(join(root, 'versions', v, 'agent.mjs')).then(() => true, () => false));

/**
 * 실행기가 띄울 판을 고른다. 확정 전 새 판(pending)은 PENDING_ATTEMPTS 번까지 시도하고,
 * 그래도 확정되지 않으면 이전 판으로 되돌린다(실패 기록). 실행기는 확정된 current 판의 node 로 이것을 부른다.
 */
export async function launchPlan(root, now = new Date()) {
  const s = await readState(root);
  if (s.pending) {
    if (s.attempts < PENDING_ATTEMPTS && (await versionReady(root, s.pending))) {
      s.attempts += 1;
      await writeState(root, s);
      return { version: s.pending, trial: true };
    }
    s.failed = { version: s.pending, message: `새 판 ${s.pending} 이 시작되지 않아 이전 판으로 되돌렸습니다.`, rolledBack: true, at: now.toISOString() };
    s.pending = null;
    s.attempts = 0;
    await writeState(root, s);
  }
  return { version: s.current, trial: false };
}

/** 새 판이 서버와 처음 통신에 성공하면 확정한다. 확정 뒤에는 current·previous 두 판만 남긴다 */
export async function confirmRunning(root, version) {
  const s = await readState(root);
  if (s.pending !== version) return false;
  s.previous = s.current;
  s.current = version;
  s.pending = null;
  s.attempts = 0;
  s.failed = null;
  await writeState(root, s);
  const keep = new Set([s.current, s.previous]);
  for (const d of await readdir(join(root, 'versions')).catch(() => [])) {
    if (!keep.has(d)) await rm(join(root, 'versions', d), { recursive: true, force: true }).catch(() => undefined);
  }
  return true;
}

/** 마지막 업데이트 실패(내려받기·풀기 실패는 여기, 새 판 시작 실패는 state.json 의 failed). heartbeat 로 서버에 알린다 */
export const updateState = { failed: null };

export async function currentUpdateFailure(root = installRoot()) {
  if (updateState.failed) return updateState.failed;
  return root ? (await readState(root)).failed : null;
}

export async function updateBackoff(version, now = Date.now(), root = installRoot()) {
  const f = await currentUpdateFailure(root);
  return !!f && f.version === version && now - Date.parse(f.at) < UPDATE_RETRY_MS;
}

/** 업무 중 보호: 받은 업무·서버의 확인 대기(hold)가 없고, 마지막 업무 뒤 UPDATE_QUIET_MS 가 지났을 때만 */
export const quietEnough = (beat, lastJobAt, now = Date.now()) => !beat.job && !beat.hold && now - lastJobAt >= UPDATE_QUIET_MS;

export function recordUpdateFailure(version, e, now = new Date()) {
  updateState.failed = {
    version: String(version).slice(0, 20),
    message: String(e?.message ?? e).slice(0, 300),
    rolledBack: typeof e?.rolledBack === 'boolean' ? e.rolledBack : null,
    at: now.toISOString(),
  };
}

/** 풀어 둔 새 판을 확인하고 pending 으로 적는다(실행 중인 판은 건드리지 않는다) */
export async function stageVersion(root, version) {
  const dir = join(root, 'versions', version);
  const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8').catch(() => '{}'));
  if (pkg.version !== version || !(await versionReady(root, version))) {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    throw new Error(`배포판 ${version} 의 구성이 맞지 않습니다.`);
  }
  const s = await readState(root);
  s.pending = version;
  s.attempts = 0;
  await writeState(root, s);
}

async function applyUpdate(update, log = console.log) {
  const root = installRoot();
  if (process.platform !== 'win32' || !root) throw new Error('자동 업데이트는 Windows 설치본에서만 됩니다. 설치 파일을 새로 받아 설치하세요.');
  const version = update.latestVersion;
  if (!VERSION_RE.test(version)) throw new Error('판 번호 형식이 맞지 않습니다.');
  const buf = await downloadVerified(update);
  const zip = join(root, `update-${version}.zip`);
  await writeFile(zip, buf);
  try {
    const r = await powershell('update.ps1', { O4O_ZIP: zip, O4O_TARGET: join(root, 'versions', version) }, 120_000);
    if (!r?.staged) throw new Error(r?.error ? `새 판을 풀지 못했습니다: ${r.error}` : '새 판을 풀지 못했습니다.');
    await stageVersion(root, version);
  } finally {
    await rm(zip, { force: true }).catch(() => undefined);
  }
  updateState.failed = null;
  log(`새 판 ${version} 을 받았습니다. 다시 시작해 새 판으로 바꿉니다(문제가 있으면 지금 판으로 돌아옵니다).`);
}

/** 업무 결과 보내기: 네트워크 오류·서버 일시 오류(5xx)는 3번까지 다시 보낸다(못 보내면 임대 만료 규칙으로 정리된다) */
export async function sendResult(server, credential, id, body, log = () => {}, wait = (ms) => new Promise((r) => setTimeout(r, ms))) {
  for (let i = 0; ; i++) {
    try {
      return await call(server, credential, `/api/pc-agent/jobs/${id}/result`, body);
    } catch (e) {
      const retry = !e.status || e.status >= 500;
      if (!retry || i >= 2) return log(`결과 전송 실패: ${e.message}`);
      await wait(2000 * (i + 1));
    }
  }
}

async function call(server, credential, path, body) {
  const res = await fetch(new URL(path, server), {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(credential ? { authorization: `Bearer ${credential}` } : {}) },
    body: JSON.stringify(body ?? {}),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(json?.error?.message ?? `HTTP ${res.status}`);
    err.status = res.status;
    err.code = json?.error?.code;
    err.nextAction = json?.error?.nextAction;
    throw err;
  }
  return json;
}

/** 연결 코드로 이 서버에 연결한다. 같은 서버의 이전 연결은 바꾸고, 다른 서버 연결은 그대로 둔다 */
export async function pair({ server, code, name = hostname() }) {
  if (!server || !code) throw new Error('pair --code <연결코드> [--server <주소>] 가 필요합니다.');
  server = originOf(server);
  const { deviceId, credential } = await call(server, null, '/api/pc-agent/pair', { code, name: String(name).slice(0, 60) || 'PC', platform: platformName(), agentVersion: AGENT_VERSION });
  await loadConnections();
  await retireLegacy(server);
  const config = await loadConfig();
  config.connections = [...(config.connections ?? []).filter((c) => c.server !== server), { server, deviceId }];
  await saveConfig(config);
  const creds = await loadCredentials();
  creds[server] = credential;
  await saveCredentials(creds);
  return { deviceId, server };
}

/** 서버를 모를 때(설치 창에 코드만 넣은 경우): 서비스 주소에 차례로 맞춰 본다. 코드는 한 서버에서만 맞는다 */
export async function pairAnyService({ code, name }) {
  let last;
  for (const d of SERVICE_DOMAINS) {
    try {
      return await pair({ server: `https://${d}`, code, name });
    } catch (e) {
      last = e;
      if (e.code !== 'PC_CODE_INVALID' && e.code !== 'VALIDATION_FAILED') throw e;
    }
  }
  throw last;
}

/** 마지막 업무를 받은 때(업무 중 업데이트 방지). 0 이면 시작 뒤 업무가 없었다 */
export const activity = { lastJobAt: 0 };

/**
 * 새 판이 있을 때 할 일: 'apply'(지금 업데이트) · 'wait'(업무 중이거나 실패 뒤 6시간 안 → 나중에) · 'notify'(자동 업데이트 불가 → 한 번 알림) · null(새 판 없음).
 * 서명이 맞는 배포판만, Windows 설치본에서, 매장 업무가 조용할 때만 자동으로 바꾼다(끄려면 auto-update off).
 */
export async function updateDecision(beat, config, { root = installRoot(), platform = process.platform, lastJobAt = activity.lastJobAt, now = Date.now(), keys = RELEASE_PUBLIC_KEYS } = {}) {
  if (!beat.update || !isOlder(AGENT_VERSION, beat.update.latestVersion)) return null;
  const auto = signatureValid(beat.update, keys) && config.autoUpdate !== false && platform === 'win32' && !!root;
  if (!auto) return 'notify';
  if (!quietEnough(beat, lastJobAt, now) || (await updateBackoff(beat.update.latestVersion, now, root))) return 'wait';
  return 'apply';
}

/** 한 번 폴링: 업무가 있으면 실행하고 결과를 보낸다 */
export async function pollOnce(config, credential, log = () => {}, root = installRoot()) {
  const beat = await call(config.server, credential, '/api/pc-agent/heartbeat', {
    agentVersion: AGENT_VERSION,
    folders: Object.keys(config.folders ?? {}),
    tasks: TASKS,
    updateError: await currentUpdateFailure(root),
  });
  // 새 판이 서버와 통신에 성공했다 → 확정(실행기가 다음부터 이 판을 띄운다)
  if (root && (await confirmRunning(root, AGENT_VERSION))) log(`새 판 ${AGENT_VERSION} 으로 바꿨습니다.`);
  if (beat.job) activity.lastJobAt = Date.now();
  const decision = await updateDecision(beat, config, { root });
  if (decision === 'apply') return { pollAfterMs: 0, job: null, update: beat.update };
  if (decision === 'notify' && pollOnce.noted !== beat.update.latestVersion) {
    pollOnce.noted = beat.update.latestVersion;
    log(
      signatureValid(beat.update)
        ? `새 버전 ${beat.update.latestVersion} 이 있습니다. 'node agent.mjs update' 로 업데이트하세요.`
        : `새 버전 ${beat.update.latestVersion} 이 있지만 이 프로그램이 확인할 수 있는 서명이 없습니다. 설치 파일을 새로 받아 설치하세요.`,
    );
  }
  if (!beat.job) return { pollAfterMs: beat.pollAfterMs ?? 5000, job: null };
  const { id, kind, input } = beat.job;
  log(`업무 ${kind} (${id}) 실행`);
  let body;
  try {
    const result = await Promise.race([runTask(config, kind, input), new Promise((_, fail) => setTimeout(() => fail(new TaskError('PC_TIMEOUT', '60초 안에 끝나지 않았습니다.')), 60_000))]);
    body = { status: 'completed', result };
  } catch (e) {
    // 알 수 없는 오류의 원문(경로 등)은 이 PC 기록에만 남기고, 서버에는 고정 안내를 보낸다
    if (!(e instanceof TaskError)) log(`업무 ${kind} 오류 원문: ${String(e?.message ?? e).slice(0, 400)}`);
    body = { status: 'failed', error: e instanceof TaskError ? { code: e.code, message: String(e.message).slice(0, 400) } : { code: 'PC_TASK_FAILED', message: PC_TASK_FAILED_MESSAGE } };
  }
  await sendResult(config.server, credential, id, body, log);
  log(`업무 ${kind} ${body.status === 'completed' ? '완료' : `실패: ${body.error.message}`}`);
  return { pollAfterMs: beat.pollAfterMs ?? 1000, job: { id, status: body.status } };
}

async function runLoop() {
  const log = (m) => console.log(`[${new Date().toLocaleString('ko-KR')}] ${m}`);
  const config = await loadConfig();
  // 0.3 까지의 프로그램 별칭 등록은 더 쓰지 않는다(실행 중인 프로그램에서 찾는다). 남은 설정은 지운다
  if (config.programs) {
    delete config.programs;
    await saveConfig(config);
  }
  log(`O4O Retail PC 연결 프로그램 ${AGENT_VERSION} 시작 — 폴더 ${Object.keys(config.folders ?? {}).length}개`);
  // 같은 PC 의 웹 화면이 설치를 확인하고 연결 코드를 건네는 창구(연결 전에도 연다)
  await startLocalWindow({
    agentVersion: AGENT_VERSION,
    deviceOf: async (service) => (await loadConnections()).find((c) => serviceOf(c.server) === service)?.deviceId ?? null,
    onPair: ({ server, code }) => pair({ server, code }),
    log,
  });
  const next = new Map(); // 서버 → 다음 폴링 시각
  const backoff = new Map(); // 서버 → 실패 뒤 기다림
  let idleNoted = false;
  for (;;) {
    const conns = await loadConnections();
    if (!conns.length) {
      if (!idleNoted) log('아직 연결된 서비스가 없습니다. 웹 화면의 ‘매장 PC 연결’에서 연결하세요.');
      idleNoted = true;
      await new Promise((r) => setTimeout(r, 2000));
      continue;
    }
    idleNoted = false;
    for (const c of conns) {
      if ((next.get(c.server) ?? 0) > Date.now()) continue;
      try {
        const r = await pollOnce({ ...(await loadConfig()), server: c.server }, c.credential, log);
        if (r.update) {
          // 자동 업데이트: 새 판을 따로 풀어 두고 종료(코드 3) → 실행기가 바로 새 판을 띄운다
          try {
            await applyUpdate(r.update, log);
            process.exit(UPDATE_EXIT_CODE);
          } catch (e) {
            recordUpdateFailure(r.update.latestVersion, e);
            log(`자동 업데이트 실패: ${e.message} 6시간 뒤 다시 시도합니다.`);
            r.pollAfterMs = 1000;
          }
        }
        backoff.delete(c.server);
        next.set(c.server, Date.now() + r.pollAfterMs);
        // 이 판이 그 서버와 통신에 성공했다(설치본이면 확정됨) → 0.5 형식 원본은 더 필요 없다
        if (await retireLegacy(c.server)) log('예전 판 연결 설정을 정리했습니다.');
      } catch (e) {
        if (e.status === 401 || e.status === 403) {
          log(`${c.server} 연결이 끊겼습니다: ${e.message} ${e.nextAction ?? ''} 화면에서 다시 연결하세요.`);
          await dropConnection(c.server);
          continue;
        }
        const wait = Math.min((backoff.get(c.server) ?? 1000) * 2, 60_000);
        backoff.set(c.server, wait);
        next.set(c.server, Date.now() + wait);
        log(`${c.server} 에 연결하지 못했습니다 (${e.message}). ${Math.round(wait / 1000)}초 뒤 다시 시도합니다.`);
      }
    }
    const soonest = Math.min(...[...next.values()]);
    await new Promise((r) => setTimeout(r, Math.max(200, Math.min(5000, soonest - Date.now()))));
  }
}

function arg(args, name) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}

async function main(argv) {
  const [cmd, sub, ...rest] = argv;
  if (cmd === 'pair') {
    const args = [sub, ...rest];
    const code = arg(args, 'code')?.trim().toUpperCase();
    const server = arg(args, 'server');
    const r = server ? await pair({ server, code, name: arg(args, 'name') }) : await pairAnyService({ code, name: arg(args, 'name') });
    console.log(`연결했습니다 (${r.server}, PC ID ${r.deviceId}).`);
  } else if (cmd === 'folder') {
    const [alias, path] = rest;
    const config = await loadConfig();
    config.folders ??= {};
    if (sub === 'add') {
      if (!ALIAS.test(alias ?? '')) throw new Error('별칭은 글자·숫자·-·_ 만, 40자 이내로 씁니다.');
      const full = resolve(path ?? '');
      if (!(await stat(full)).isDirectory()) throw new Error('폴더가 아닙니다.');
      config.folders[alias] = full;
    } else if (sub === 'remove') delete config.folders[alias];
    else throw new Error('folder add <별칭> <경로> | folder remove <별칭>');
    await saveConfig(config);
    console.log(`폴더 목록: ${Object.keys(config.folders).join(', ') || '없음'}`);
  } else if (cmd === 'status') {
    const config = await loadConfig();
    const root = installRoot();
    const connections = (await loadConnections()).map(({ server, deviceId }) => ({ server, deviceId }));
    console.log(JSON.stringify({ version: AGENT_VERSION, autoUpdate: config.autoUpdate !== false, installRoot: root, install: root ? await readState(root) : null, connections, folders: config.folders, configDir: configDir() }, null, 2));
  } else if (cmd === 'run') {
    await runLoop();
  } else if (cmd === 'auto-update') {
    const config = await loadConfig();
    config.autoUpdate = sub === 'on';
    await saveConfig(config);
    console.log(`자동 업데이트: ${config.autoUpdate ? '켬' : '끔'}`);
  } else if (cmd === 'update') {
    const config = await loadConfig();
    const [conn] = await loadConnections();
    if (!conn) throw new Error('아직 연결되지 않았습니다. 웹 화면의 ‘매장 PC 연결’에서 연결하세요.');
    const beat = await call(conn.server, conn.credential, '/api/pc-agent/heartbeat', { agentVersion: AGENT_VERSION, folders: Object.keys(config.folders ?? {}), tasks: TASKS });
    if (!beat.update || !isOlder(AGENT_VERSION, beat.update.latestVersion)) console.log(`최신 버전(${AGENT_VERSION})입니다.`);
    else if (!signatureValid(beat.update)) throw new Error('새 판의 서명을 확인할 수 없습니다. 설치 파일을 새로 받아 설치하세요.');
    else {
      await applyUpdate(beat.update);
      console.log('실행 중인 연결 프로그램이 다시 시작될 때 새 판으로 바뀝니다. 바로 바꾸려면 Windows 에서 로그아웃 후 다시 로그인하세요.');
    }
  } else if (cmd === 'launch-plan') {
    // 실행기(launcher.ps1)가 띄울 판을 묻는다: 한 줄 JSON
    const root = installRoot();
    console.log(JSON.stringify(root ? await launchPlan(root) : { version: null, trial: false }));
  } else {
    console.log('사용법: pair | folder add/remove | status | run | update | auto-update on/off | launch-plan  (agent.mjs 맨 위 설명 참고)');
  }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith(`${sep}agent.mjs`)) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
