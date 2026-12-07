#!/usr/bin/env node
/*
 * O4O Retail 매장 PC 연결 프로그램 (약국 O4O local-agent 방식 계승, 단순화).
 *
 * - 바깥으로만 접속한다(HTTPS 폴링). PC 에 열리는 포트가 없다.
 * - 화면에서 받은 일회용 연결 코드(2분)로 PC 자격증명을 받는다. 자격증명은 이 PC 의 사용자 폴더에만 둔다(권한 600).
 * - 서버·AI 는 정해진 업무 종류만 요청할 수 있다. 폴더·프로그램은 이 PC 에서 사용자가 등록한 별칭으로만 가리킨다.
 *   서버가 경로·명령줄·인자를 보내지 못한다.
 * - 웹 열기·프로그램 실행은 서버에서 사람이 확인한 업무만 내려온다.
 * - 창 조작(Windows): 등록한 프로그램의 창 하나 안에서만, 요청 1건 = 왼쪽 클릭 1회 · 한 줄 입력 · ENTER/TAB/ESC 1회.
 *   창은 등록한 실행 파일 이름으로 찾고(제목·화면 내용은 서버로 보내지 않는다), 정확히 하나일 때만 다룬다.
 *   대화상자·로그인/비밀번호 창이 있으면 멈추고 사람에게 넘긴다. PowerShell 은 저장소에 있는 스크립트(windows/*.ps1)만
 *   -File 로 실행하고, 값은 환경변수로만 넘긴다(명령줄 조립·셸 없음).
 *
 * 사용법:
 *   node agent.mjs pair --server https://api.example --code ABCD2345 --name "카운터 PC"
 *   node agent.mjs folder add 거래처엑셀 "C:\\Users\\me\\Documents\\거래처"
 *   node agent.mjs program add 포스 "C:\\POS\\pos.exe"
 *   node agent.mjs status
 *   node agent.mjs run
 */
import { execFile, spawn } from 'node:child_process';
import { mkdir, readFile, readdir, realpath, stat, writeFile, chmod } from 'node:fs/promises';
import { homedir, platform as osPlatform, release, arch } from 'node:os';
import { basename, dirname, extname, join, resolve, sep, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';

export const AGENT_VERSION = '0.2.0';
const WINDOW_TASKS = ['window.check', 'window.focus', 'window.input'];
export const TASKS = ['system.info', 'files.list', 'excel.read', 'web.open', 'program.run', ...(process.platform === 'win32' ? WINDOW_TASKS : [])];
const ALIAS = /^[\p{L}\p{N}_-]{1,40}$/u;

export function configDir() {
  if (process.env.O4O_AGENT_HOME) return process.env.O4O_AGENT_HOME;
  if (process.platform === 'win32' && process.env.APPDATA) return join(process.env.APPDATA, 'o4o-retail-agent');
  return join(homedir(), '.o4o-retail-agent');
}
const configPath = () => join(configDir(), 'config.json');
const credentialPath = () => join(configDir(), 'credential');

export async function loadConfig() {
  try {
    return JSON.parse(await readFile(configPath(), 'utf8'));
  } catch {
    return { server: null, folders: {}, programs: {} };
  }
}
async function saveConfig(c) {
  await mkdir(configDir(), { recursive: true, mode: 0o700 });
  await writeFile(configPath(), JSON.stringify(c, null, 2));
}
async function loadCredential() {
  try {
    return (await readFile(credentialPath(), 'utf8')).trim();
  } catch {
    return null;
  }
}

const platformName = () => ({ win32: 'windows', darwin: 'macos' })[process.platform] ?? 'linux';

class TaskError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** 등록 폴더 안의 파일만. 하위·상위 경로와 링크로 빠져나가는 것을 막는다 */
async function fileInFolder(config, folderAlias, file) {
  const folder = config.folders?.[folderAlias];
  if (!folder) throw new TaskError('PC_FOLDER_UNKNOWN', `이 PC 에 '${folderAlias}' 폴더가 등록되어 있지 않습니다.`);
  if (!file || basename(file) !== file || file === '.' || file === '..') throw new TaskError('PC_FILE_NAME', '파일 이름만 받을 수 있습니다.');
  const base = await realpath(folder);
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

const SENSITIVE_TITLE = /로그인|비밀번호|암호|인증|password|passcode|log ?in|sign ?in|otp|verification/i;

function powershell(script, env = {}) {
  const file = join(dirname(fileURLToPath(import.meta.url)), 'windows', script);
  return new Promise((ok, fail) =>
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file],
      { timeout: 20000, windowsHide: true, env: { ...process.env, ...env } },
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
};

/** 등록한 프로그램(실행 파일 이름)의 창들. 대화상자(소유 창)는 따로 */
async function programWindows(config, alias, win, waitSeconds = 0) {
  const exe = config.programs?.[alias];
  if (!exe) throw new TaskError('PC_PROGRAM_UNKNOWN', `이 PC 에 '${alias}' 프로그램이 등록되어 있지 않습니다.`);
  // Windows 경로(\\) 도 / 도 처리한다
  const proc = win32.basename(exe, win32.extname(exe)).toLowerCase();
  const until = Date.now() + Math.min(Number(waitSeconds) || 0, 30) * 1000;
  for (;;) {
    const all = (await win.list()).filter((w) => String(w.process ?? '').toLowerCase() === proc);
    const main = all.filter((w) => !w.owned && w.title);
    if (main.length || Date.now() >= until) return { main, dialogs: all.filter((w) => w.owned) };
    await new Promise((r) => setTimeout(r, 1000));
  }
}

function onlyWindow(alias, found) {
  if (!found.main.length) throw new TaskError('PC_WINDOW_NOT_FOUND', `'${alias}' 프로그램 창이 열려 있지 않습니다. 프로그램을 먼저 실행하세요.`);
  if (found.main.length > 1) throw new TaskError('PC_WINDOW_AMBIGUOUS', `'${alias}' 프로그램 창이 ${found.main.length}개라 어느 창인지 정할 수 없습니다. 하나만 남기고 닫으세요.`);
  return found.main[0];
}

function needsPerson(alias, found, target) {
  if (found.dialogs.length) return `'${alias}' 프로그램에 대화상자가 떠 있습니다. 사람이 직접 확인·닫은 뒤 다시 실행하세요.`;
  if (SENSITIVE_TITLE.test(target.title ?? '')) return `'${alias}' 창이 로그인·비밀번호 화면으로 보입니다. 로그인은 사람이 직접 하세요.`;
  return null;
}

async function windowTask(config, kind, input, win) {
  if (process.platform !== 'win32' && win === windowsBridge) throw new TaskError('PC_PLATFORM_UNSUPPORTED', '창 조작은 Windows PC 에서만 됩니다.');
  const found = await programWindows(config, input.program, win, input.waitSeconds);
  if (kind === 'window.check') {
    return {
      program: input.program,
      found: found.main.length > 0,
      windowCount: found.main.length,
      foreground: found.main.some((w) => w.foreground),
      minimized: found.main.length > 0 && found.main.every((w) => w.minimized),
      dialogOpen: found.dialogs.length > 0,
    };
  }
  const target = onlyWindow(input.program, found);
  if (kind === 'window.focus') {
    const r = await win.activate(target.hwnd);
    if (r?.error) throw new TaskError(r.error, '창을 앞으로 가져오지 못했습니다.');
    if (!r?.foreground) throw new TaskError('PC_WINDOW_NOT_FOREGROUND', 'Windows 가 창을 앞으로 가져오지 못하게 했습니다. 작업 표시줄에서 창을 한 번 눌러 주세요.');
    return { program: input.program, activated: true };
  }
  // window.input
  const stop = needsPerson(input.program, found, target);
  if (stop) throw new TaskError('PC_USER_ACTION_REQUIRED', stop);
  if (!target.foreground) throw new TaskError('PC_WINDOW_NOT_FOREGROUND', `'${input.program}' 창이 앞에 있지 않습니다. '창 앞으로' 단계를 먼저 실행하세요.`);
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
  return { program: input.program, done: action.action, ...(action.action === 'type' ? { typedLength: action.text.length } : {}), ...(action.action === 'key' ? { key: action.key } : {}) };
}

export async function runTask(config, kind, input, deps = {}) {
  if (WINDOW_TASKS.includes(kind)) return windowTask(config, kind, input, deps.windows ?? windowsBridge);
  switch (kind) {
    case 'system.info':
      return {
        agentVersion: AGENT_VERSION,
        platform: platformName(),
        osRelease: release(),
        arch: arch(),
        node: process.version,
        folders: Object.keys(config.folders ?? {}),
        programs: Object.keys(config.programs ?? {}),
        tasks: TASKS,
      };
    case 'files.list': {
      const folder = config.folders?.[input.folder];
      if (!folder) throw new TaskError('PC_FOLDER_UNKNOWN', `이 PC 에 '${input.folder}' 폴더가 등록되어 있지 않습니다.`);
      const entries = await readdir(folder, { withFileTypes: true });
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
      return { file: input.file, header: rows[0] ?? [], rows: rows.slice(1, maxRows + 1), totalRows: Math.max(rows.length - 1, 0), truncated: rows.length - 1 > maxRows };
    }
    case 'web.open': {
      const url = new URL(input.url);
      if (url.protocol !== 'https:') throw new TaskError('PC_URL', 'https 주소만 엽니다.');
      const [cmd, args] =
        process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url.href]] : process.platform === 'darwin' ? ['open', [url.href]] : ['xdg-open', [url.href]];
      await new Promise((ok, fail) => execFile(cmd, args, { timeout: 15000 }, (e) => (e ? fail(new TaskError('PC_OPEN_FAILED', '브라우저를 열지 못했습니다.')) : ok())));
      return { opened: url.origin };
    }
    case 'program.run': {
      const path = config.programs?.[input.program];
      if (!path) throw new TaskError('PC_PROGRAM_UNKNOWN', `이 PC 에 '${input.program}' 프로그램이 등록되어 있지 않습니다.`);
      // 셸을 거치지 않고, 인자 없이 실행만 한다
      const child = spawn(path, [], { detached: true, stdio: 'ignore', shell: false });
      await new Promise((ok, fail) => {
        child.once('error', () => fail(new TaskError('PC_PROGRAM_FAILED', '프로그램을 실행하지 못했습니다.')));
        child.once('spawn', ok);
      });
      child.unref();
      return { started: input.program };
    }
    default:
      throw new TaskError('PC_TASK_UNKNOWN', `이 연결 프로그램 버전은 '${kind}' 업무를 모릅니다. 연결 프로그램을 업데이트하세요.`);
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

export async function pair({ server, code, name }) {
  if (!server || !code || !name) throw new Error('pair --server <주소> --code <연결코드> --name <PC 이름> 이 필요합니다.');
  const { deviceId, credential } = await call(server, null, '/api/pc-agent/pair', { code, name, platform: platformName(), agentVersion: AGENT_VERSION });
  const config = await loadConfig();
  config.server = server;
  config.deviceId = deviceId;
  await saveConfig(config);
  await writeFile(credentialPath(), credential, { mode: 0o600 });
  await chmod(credentialPath(), 0o600).catch(() => undefined);
  return { deviceId };
}

/** 한 번 폴링: 업무가 있으면 실행하고 결과를 보낸다 */
export async function pollOnce(config, credential, log = () => {}) {
  const beat = await call(config.server, credential, '/api/pc-agent/heartbeat', {
    agentVersion: AGENT_VERSION,
    folders: Object.keys(config.folders ?? {}),
    programs: Object.keys(config.programs ?? {}),
    tasks: TASKS,
  });
  if (!beat.job) return { pollAfterMs: beat.pollAfterMs ?? 5000, job: null };
  const { id, kind, input } = beat.job;
  log(`업무 ${kind} (${id}) 실행`);
  let body;
  try {
    const result = await Promise.race([runTask(config, kind, input), new Promise((_, fail) => setTimeout(() => fail(new TaskError('PC_TIMEOUT', '60초 안에 끝나지 않았습니다.')), 60_000))]);
    body = { status: 'completed', result };
  } catch (e) {
    body = { status: 'failed', error: { code: e instanceof TaskError ? e.code : 'PC_TASK_FAILED', message: String(e.message ?? e).slice(0, 400) } };
  }
  await call(config.server, credential, `/api/pc-agent/jobs/${id}/result`, body).catch((e) => log(`결과 전송 실패: ${e.message}`));
  log(`업무 ${kind} ${body.status === 'completed' ? '완료' : `실패: ${body.error.message}`}`);
  return { pollAfterMs: beat.pollAfterMs ?? 1000, job: { id, status: body.status } };
}

async function runLoop() {
  const config = await loadConfig();
  const credential = await loadCredential();
  if (!config.server || !credential) throw new Error('아직 연결되지 않았습니다. 먼저 pair 를 실행하세요.');
  const log = (m) => console.log(`[${new Date().toLocaleString('ko-KR')}] ${m}`);
  log(`O4O Retail PC 연결 프로그램 ${AGENT_VERSION} 시작 — 폴더 ${Object.keys(config.folders).length}개, 프로그램 ${Object.keys(config.programs).length}개`);
  let wait = 1000;
  for (;;) {
    try {
      const r = await pollOnce(await loadConfig(), credential, log);
      wait = r.pollAfterMs;
    } catch (e) {
      if (e.status === 401 || e.status === 403) {
        log(`연결이 끊겼습니다: ${e.message} ${e.nextAction ?? ''}`);
        process.exit(2);
      }
      wait = Math.min(wait * 2, 60_000);
      log(`서버에 연결하지 못했습니다 (${e.message}). ${Math.round(wait / 1000)}초 뒤 다시 시도합니다.`);
    }
    await new Promise((r) => setTimeout(r, wait));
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
    const r = await pair({ server: arg(args, 'server'), code: arg(args, 'code'), name: arg(args, 'name') });
    console.log(`연결했습니다 (PC ID ${r.deviceId}). 'node agent.mjs run' 으로 시작하세요.`);
  } else if (cmd === 'folder' || cmd === 'program') {
    const [alias, path] = rest;
    const key = cmd === 'folder' ? 'folders' : 'programs';
    const config = await loadConfig();
    config[key] ??= {};
    if (sub === 'add') {
      if (!ALIAS.test(alias ?? '')) throw new Error('별칭은 글자·숫자·-·_ 만, 40자 이내로 씁니다.');
      const full = resolve(path ?? '');
      const s = await stat(full);
      if (cmd === 'folder' ? !s.isDirectory() : !s.isFile()) throw new Error(cmd === 'folder' ? '폴더가 아닙니다.' : '실행 파일이 아닙니다.');
      config[key][alias] = full;
    } else if (sub === 'remove') delete config[key][alias];
    else throw new Error(`${cmd} add <별칭> <경로> | ${cmd} remove <별칭>`);
    await saveConfig(config);
    console.log(`${cmd === 'folder' ? '폴더' : '프로그램'} 목록: ${Object.keys(config[key]).join(', ') || '없음'}`);
  } else if (cmd === 'status') {
    const config = await loadConfig();
    console.log(JSON.stringify({ server: config.server, deviceId: config.deviceId, paired: !!(await loadCredential()), folders: config.folders, programs: config.programs, configDir: configDir() }, null, 2));
  } else if (cmd === 'run') {
    await runLoop();
  } else {
    console.log('사용법: pair | folder add/remove | program add/remove | status | run  (agent.mjs 맨 위 설명 참고)');
  }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith(`${sep}agent.mjs`)) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
