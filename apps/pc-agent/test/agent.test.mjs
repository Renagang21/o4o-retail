import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import {
  AGENT_VERSION,
  PC_TASK_FAILED_MESSAGE,
  PENDING_ATTEMPTS,
  UPDATE_QUIET_MS,
  confirmRunning,
  currentUpdateFailure,
  downloadVerified,
  installRoot,
  isOlder,
  launchPlan,
  pollOnce,
  readState,
  recordUpdateFailure,
  releaseMessage,
  runTask,
  signatureValid,
  stageVersion,
  updateBackoff,
  updateDecision,
  updateState,
  writeState,
} from '../agent.mjs';
import { makeXlsx } from './xlsx.mjs';

const dir = await mkdtemp(join(tmpdir(), 'agent-'));
await writeFile(join(dir, '상품.xlsx'), makeXlsx([['바코드', '상품명', '재고'], ['8801234567893', '예시 수분크림', 12], ['8809876543210', '예시 핸드크림', 3]]));
await writeFile(join(dir, 'old.xls'), 'x');
const config = { folders: { 상품: dir } };

test('xlsx 를 표로 읽는다', async () => {
  const r = await runTask(config, 'excel.read', { folder: '상품', file: '상품.xlsx', maxRows: 1 });
  assert.deepEqual(r.header, ['바코드', '상품명', '재고']);
  assert.deepEqual(r.rows, [['8801234567893', '예시 수분크림', 12]]);
  assert.equal(r.totalRows, 2);
  assert.equal(r.truncated, true);
});

test('잘림 판단은 읽을 줄 수 경계에서 전체 줄 수로 한다(정확히 한도면 끝까지 읽음)', async () => {
  await writeFile(join(dir, '판매.csv'), '날짜,상품명,수량\n' + Array.from({ length: 3 }, (_, i) => `2026-12-01,가상 ${i},1`).join('\n') + '\n');
  const exact = await runTask(config, 'excel.read', { folder: '상품', file: '판매.csv', maxRows: 3 });
  assert.equal(exact.rows.length, 3);
  assert.equal(exact.totalRows, 3);
  assert.equal(exact.truncated, false);
  // 고친 때를 알린다: 서버가 '이번 절차에서 새로 내보낸 파일인지' 본다
  assert.ok(Math.abs(Date.parse(exact.modifiedAt) - Date.now()) < 60_000);
  const cut = await runTask(config, 'excel.read', { folder: '상품', file: '판매.csv', maxRows: 2 });
  assert.equal(cut.rows.length, 2);
  assert.equal(cut.truncated, true);
});

test('등록 폴더 밖·경로·옛 xls·모르는 별칭은 거부한다', async () => {
  await assert.rejects(runTask(config, 'excel.read', { folder: '상품', file: '../x.csv' }), { code: 'PC_FILE_NAME' });
  await assert.rejects(runTask(config, 'excel.read', { folder: '상품', file: 'old.xls' }), { code: 'PC_FORMAT_UNSUPPORTED' });
  await assert.rejects(runTask(config, 'files.list', { folder: '없음' }), { code: 'PC_FOLDER_UNKNOWN' });
  // 프로그램 실행 업무는 없다(사용자가 직접 실행한다)
  await assert.rejects(runTask(config, 'program.run', { program: 'notepad' }), { code: 'PC_TASK_UNKNOWN' });
  await assert.rejects(runTask(config, 'shell.exec', {}), { code: 'PC_TASK_UNKNOWN' });
  await assert.rejects(runTask(config, 'web.open', { url: 'http://example.com' }), { code: 'PC_URL' });
});

test('system.info 는 경로가 아닌 별칭만 알린다', async () => {
  const r = await runTask(config, 'system.info', {});
  assert.deepEqual(r.folders, ['상품']);
  assert.ok(!JSON.stringify(r).includes(dir));
});

// ── 창 조작: 가짜 Windows 창 도구로 판단 규칙을 시험한다 (실제 Windows 실기는 따로) ──
function fakeWindows(windows) {
  const calls = [];
  return {
    calls,
    list: async () => windows,
    activate: async (hwnd) => {
      calls.push(['activate', hwnd]);
      for (const w of windows) w.foreground = w.hwnd === hwnd;
      return { foreground: true };
    },
    input: async (hwnd, a) => {
      calls.push(['input', hwnd, a]);
      return { done: a.action };
    },
    elements: async () => ({
      elements: [
        { type: 'Button', name: '판매 등록', automationId: 'btnSale', enabled: true },
        { type: 'Edit', name: '비밀번호', automationId: 'txtPw', enabled: true, password: true },
        { type: 'Edit', name: '바코드', automationId: 'txtCode', enabled: true },
      ],
    }),
    invoke: async (hwnd, a) => {
      calls.push(['invoke', hwnd, a]);
      if (a.name === '없는 단추') return { error: 'PC_ELEMENT_NOT_FOUND' };
      return { done: a.action, type: a.type ?? 'Button' };
    },
  };
}
const cfg = { folders: {} };
/** 작업표시줄 창(taskbar)·대화상자(owned)·트레이 창(taskbar:false) */
const w = (hwnd, pid, process, label, title, extra = {}) => ({ hwnd, pid, process, label, title, minimized: false, owned: false, taskbar: true, foreground: false, ...extra });

test('실행 중인 프로그램 목록: 작업표시줄 창만(최소화 포함), 프로그램 이름으로 묶고, 창이 하나면 제목을 보내지 않는다', async () => {
  const win = fakeWindows([
    w('11', 100, 'PosMain', '', '포스 - 홍길동 매장', { minimized: true }),
    w('21', 200, 'EXCEL', 'Microsoft Excel', '거래처 매입.xlsx - Excel'),
    w('22', 200, 'EXCEL', 'Microsoft Excel', '김철수 주문서 2026년 12월 매입 정리 최종본 수정.xlsx - Excel'),
    w('31', 300, 'TrayApp', '트레이', '숨은 창', { taskbar: false }),
    w('32', 200, 'EXCEL', 'Microsoft Excel', '저장', { owned: true, taskbar: false }),
  ]);
  const r = await runTask(cfg, 'window.check', {}, { windows: win });
  assert.equal(r.total, 2);
  assert.deepEqual(r.running[0], { program: 'PosMain', process: 'PosMain', windows: [{ window: '11', minimized: true, foreground: false }] });
  assert.deepEqual(r.running[1].windows.map((x) => x.window), ['21', '22']);
  assert.ok(r.running[1].windows.every((x) => x.title.length <= 40));
  assert.ok(!JSON.stringify(r).includes('홍길동'));
  assert.ok(!JSON.stringify(r).includes('트레이'));
});

test('등록 없이 이름으로 찾는다: 실행 파일 이름·프로그램 설명, 대소문자·.exe 무시, 일부만 맞아도', async () => {
  const win = fakeWindows([w('21', 200, 'EXCEL', 'Microsoft Excel', '매입.xlsx'), w('41', 400, 'notepad', '메모장', '제목 없음')]);
  for (const q of ['excel', 'EXCEL.EXE', 'Microsoft Excel', 'micro']) {
    const r = await runTask(cfg, 'window.check', { program: q }, { windows: win });
    assert.equal(r.found, true, q);
    assert.deepEqual(r.matches.map((m) => m.program), ['Microsoft Excel'], q);
  }
  assert.deepEqual((await runTask(cfg, 'window.check', { program: '메모장' }, { windows: win })).matches[0].windows, [{ window: '41', minimized: false, foreground: false }]);
});

test('요청한 프로그램이 없으면 실패 대신 지금 실행 중인 목록을 주고, 작업 요청은 실행하지 않고 멈춘다', async () => {
  const win = fakeWindows([w('41', 400, 'notepad', '메모장', '제목 없음')]);
  const r = await runTask(cfg, 'window.check', { program: '포스' }, { windows: win });
  assert.equal(r.found, false);
  assert.deepEqual(r.running.map((g) => g.program), ['메모장']);
  await assert.rejects(runTask(cfg, 'window.focus', { program: '포스' }, { windows: win }), (e) => e.code === 'PC_PROGRAM_NOT_RUNNING' && /메모장/.test(e.message) && /직접 실행/.test(e.message));
  assert.equal(win.calls.length, 0);
});

test('최소화한 창도 찾아 앞으로 가져오고(되살림), 그 뒤 입력한다. 앞에 없으면 입력하지 않고, 입력 글자는 결과에 싣지 않는다', async () => {
  const win = fakeWindows([w('11', 100, 'PosMain', '', '포스', { minimized: true })]);
  await assert.rejects(runTask(cfg, 'window.input', { program: 'posmain', action: 'key', key: 'ENTER' }, { windows: win }), { code: 'PC_WINDOW_NOT_FOREGROUND' });
  assert.equal(win.calls.length, 0);
  assert.deepEqual(await runTask(cfg, 'window.focus', { program: 'posmain' }, { windows: win }), { program: 'PosMain', window: '11', activated: true, restored: true });
  const typed = await runTask(cfg, 'window.input', { program: 'posmain', action: 'type', text: '수분크림' }, { windows: win });
  assert.deepEqual(typed, { program: 'PosMain', window: '11', done: 'type', typedLength: 4 });
  await runTask(cfg, 'window.input', { program: 'posmain', action: 'click', x: 0.5, y: 0.1 }, { windows: win });
  assert.deepEqual(win.calls.at(-1), ['input', '11', { action: 'click', x: 0.5, y: 0.1 }]);
  await assert.rejects(runTask(cfg, 'window.input', { program: 'posmain', action: 'key', key: 'F5' }, { windows: win }), { code: 'PC_INPUT_KEY' });
  await assert.rejects(runTask(cfg, 'window.input', { program: 'posmain', action: 'type', text: 'a\nb' }, { windows: win }), { code: 'PC_INPUT_TEXT' });
  await assert.rejects(runTask(cfg, 'window.input', { program: 'posmain', action: 'click', x: 2, y: 0 }, { windows: win }), { code: 'PC_INPUT_OUT_OF_BOUNDS' });
});

test('같은 프로그램 창이 여럿이면 닫으라 하지 않고 고르게 하고, 고른 창(window)으로 진행한다', async () => {
  const win = fakeWindows([w('21', 200, 'EXCEL', 'Microsoft Excel', '매입.xlsx'), w('22', 201, 'EXCEL', 'Microsoft Excel', '판매.xlsx')]);
  await assert.rejects(runTask(cfg, 'window.focus', { program: 'excel' }, { windows: win }), (e) => e.code === 'PC_WINDOW_AMBIGUOUS' && !/닫/.test(e.message) && /window/.test(e.message));
  const r = await runTask(cfg, 'window.focus', { program: 'excel', window: '22' }, { windows: win });
  assert.deepEqual(r, { program: 'Microsoft Excel', window: '22', activated: true, restored: false });
  assert.deepEqual(win.calls.at(-1), ['activate', '22']);
  // 다른 프로그램의 창 id 는 받지 않는다
  await assert.rejects(runTask(cfg, 'window.focus', { program: 'notepad', window: '22' }, { windows: win }), { code: 'PC_WINDOW_NOT_FOUND' });
  // 이름이 여러 프로그램에 맞으면 프로그램을 고르게 한다
  const both = fakeWindows([w('21', 200, 'EXCEL', 'Microsoft Excel', 'a'), w('51', 500, 'pos', '포스 관리', 'b'), w('52', 600, 'posagent', '포스 연동', 'c')]);
  await assert.rejects(runTask(cfg, 'window.focus', { program: '포스' }, { windows: both }), { code: 'PC_PROGRAM_AMBIGUOUS' });
});

test('작업 중 창이 닫히거나 다른 창이 앞으로 오면 실제 상태로 다시 판단해 멈춘다', async () => {
  const list = [w('21', 200, 'EXCEL', 'Microsoft Excel', '매입.xlsx', { foreground: true })];
  const win = fakeWindows(list);
  assert.equal((await runTask(cfg, 'window.input', { program: 'excel', window: '21', action: 'key', key: 'TAB' }, { windows: win })).done, 'key');
  // 다른 창이 앞으로
  list[0].foreground = false;
  list.push(w('41', 400, 'notepad', '메모장', '메모', { foreground: true }));
  await assert.rejects(runTask(cfg, 'window.input', { program: 'excel', window: '21', action: 'key', key: 'TAB' }, { windows: win }), { code: 'PC_WINDOW_NOT_FOREGROUND' });
  // 창이 닫힘
  list.splice(0, 1);
  await assert.rejects(runTask(cfg, 'window.input', { program: 'excel', window: '21', action: 'key', key: 'TAB' }, { windows: win }), { code: 'PC_WINDOW_NOT_FOUND' });
  assert.equal((await runTask(cfg, 'window.check', { program: 'excel' }, { windows: win })).found, false);
});

test('대화상자·로그인 창은 사람에게 넘긴다', async () => {
  const dialog = fakeWindows([w('11', 100, 'PosMain', '', '포스', { foreground: true }), w('13', 100, 'PosMain', '', '저장하시겠습니까?', { owned: true, taskbar: false })]);
  await assert.rejects(runTask(cfg, 'window.input', { program: 'posmain', action: 'key', key: 'ENTER' }, { windows: dialog }), { code: 'PC_USER_ACTION_REQUIRED' });
  assert.equal((await runTask(cfg, 'window.check', { program: 'posmain' }, { windows: dialog })).dialogOpen, true);
  const login = fakeWindows([w('11', 100, 'PosMain', '', '포스 로그인', { foreground: true })]);
  await assert.rejects(runTask(cfg, 'window.input', { program: 'posmain', action: 'type', text: 'abc' }, { windows: login }), { code: 'PC_USER_ACTION_REQUIRED' });
  assert.equal(login.calls.length, 0);
  // 여러 창 고르기용 제목에도 로그인 창 제목은 싣지 않는다
  const two = fakeWindows([w('11', 100, 'PosMain', '', '포스 로그인 - 관리자'), w('12', 100, 'PosMain', '', '판매')]);
  const r = await runTask(cfg, 'window.check', { program: 'posmain' }, { windows: two });
  assert.deepEqual(r.matches[0].windows.map((x) => x.title), ['(로그인·인증 창)', '판매']);
});

test('Windows 가 아니면 실제 창 도구를 쓰지 않는다', { skip: process.platform === 'win32' }, async () => {
  await assert.rejects(runTask(cfg, 'window.check', { program: 'excel' }), { code: 'PC_PLATFORM_UNSUPPORTED' });
});

test('창 요소 보기: 비밀번호 칸 이름은 비우고, 종류로 거른다', async () => {
  const win = fakeWindows([w('11', 100, 'PosMain', '', '포스')]);
  const all = await runTask(cfg, 'window.elements', { program: 'posmain' }, { windows: win });
  assert.equal(all.total, 3);
  assert.deepEqual(all.elements[1], { type: 'Edit', name: '', automationId: 'txtPw', enabled: true, password: true });
  const buttons = await runTask(cfg, 'window.elements', { program: 'posmain', type: 'Button' }, { windows: win });
  assert.deepEqual(buttons.elements.map((e) => e.name), ['판매 등록']);
});

test('창 요소 누르기·입력: 앞에 있을 때만, 대상이 있어야 하고, 입력 글자는 결과에 싣지 않는다', async () => {
  const win = fakeWindows([w('11', 100, 'PosMain', '', '포스')]);
  await assert.rejects(runTask(cfg, 'window.invoke', { program: 'posmain', name: '판매 등록', action: 'invoke' }, { windows: win }), { code: 'PC_WINDOW_NOT_FOREGROUND' });
  await runTask(cfg, 'window.focus', { program: 'posmain' }, { windows: win });
  await assert.rejects(runTask(cfg, 'window.invoke', { program: 'posmain', action: 'invoke' }, { windows: win }), { code: 'PC_ELEMENT_TARGET' });
  await assert.rejects(runTask(cfg, 'window.invoke', { program: 'posmain', automationId: 'txtCode', action: 'set' }, { windows: win }), { code: 'PC_INPUT_TEXT' });
  const set = await runTask(cfg, 'window.invoke', { program: 'posmain', automationId: 'txtCode', type: 'Edit', action: 'set', text: '8801234567893' }, { windows: win });
  assert.deepEqual(set, { program: 'PosMain', window: '11', done: 'set', type: 'Edit', typedLength: 13 });
  assert.ok(!JSON.stringify(set).includes('8801234567893'));
  assert.equal((await runTask(cfg, 'window.invoke', { program: 'posmain', name: '판매 등록', action: 'invoke' }, { windows: win })).done, 'invoke');
  await assert.rejects(runTask(cfg, 'window.invoke', { program: 'posmain', name: '없는 단추', action: 'invoke' }, { windows: win }), { code: 'PC_ELEMENT_NOT_FOUND' });
  const login = fakeWindows([w('11', 100, 'PosMain', '', '포스 로그인', { foreground: true })]);
  await assert.rejects(runTask(cfg, 'window.invoke', { program: 'posmain', name: '확인', action: 'invoke' }, { windows: login }), { code: 'PC_USER_ACTION_REQUIRED' });
  assert.equal(login.calls.length, 0);
});

test('업데이트: 버전 비교, 고정 공개키 서명, sha256 확인', async () => {
  assert.equal(isOlder('0.2.9', '0.3.0'), true);
  assert.equal(isOlder('0.3.0', '0.3.0'), false);
  assert.equal(isOlder('1.0.0', '0.9.9'), false);
  const body = Buffer.from('배포판');
  const sha256 = createHash('sha256').update(body).digest('hex');
  const fake = async () => ({ ok: true, status: 200, arrayBuffer: async () => body });
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const keys = [publicKey.export({ type: 'spki', format: 'der' }).toString('base64')];
  const other = generateKeyPairSync('ed25519').privateKey;
  const sig = (v, h, k = privateKey) => sign(null, releaseMessage(v, h), k).toString('base64');
  const good = { latestVersion: '0.4.0', downloadUrl: 'https://example.com/a.zip', sha256, signature: sig('0.4.0', sha256) };

  assert.deepEqual(await downloadVerified(good, fake, keys), body);
  // 공개키가 없으면 업데이트하지 않는다
  await assert.rejects(downloadVerified(good, fake, []), /공개키/);
  // 서명 없음·다른 키·버전 바꿔치기·sha256 바꿔치기는 거부
  await assert.rejects(downloadVerified({ ...good, signature: undefined }, fake, keys), /서명/);
  await assert.rejects(downloadVerified({ ...good, signature: sig('0.4.0', sha256, other) }, fake, keys), /서명/);
  assert.equal(signatureValid({ ...good, latestVersion: '0.5.0' }, keys), false);
  const evil = createHash('sha256').update('악성').digest('hex');
  assert.equal(signatureValid({ ...good, sha256: evil }, keys), false);
  // 서명은 맞지만 내려받은 파일이 다르면 거부
  await assert.rejects(downloadVerified({ ...good, sha256: evil, signature: sig('0.4.0', evil) }, fake, keys), /sha256/);
  await assert.rejects(downloadVerified({ ...good, downloadUrl: 'http://example.com/a.zip' }, fake, keys), /https/);
  await assert.rejects(downloadVerified({ ...good, sha256: undefined }, fake, keys), /sha256/);
  // 끊김·서버 오류(5xx)는 한 번 더 받고, 4xx 는 다시 받지 않는다
  let calls = 0;
  const flaky = async () => (++calls === 1 ? Promise.reject(new Error('socket hang up')) : fake());
  assert.deepEqual(await downloadVerified(good, flaky, keys), body);
  assert.equal(calls, 2);
  calls = 0;
  const down = async () => (++calls, { ok: false, status: 503 });
  await assert.rejects(downloadVerified(good, down, keys), /503/);
  assert.equal(calls, 2);
  calls = 0;
  const missing = async () => (++calls, { ok: false, status: 404 });
  await assert.rejects(downloadVerified(good, missing, keys), /404/);
  assert.equal(calls, 1);
});

async function fakeInstall(versions, state) {
  const root = await mkdtemp(join(tmpdir(), 'o4o-install-'));
  for (const v of versions) {
    await mkdir(join(root, 'versions', v), { recursive: true });
    await writeFile(join(root, 'versions', v, 'agent.mjs'), '// fake');
    await writeFile(join(root, 'versions', v, 'package.json'), JSON.stringify({ version: v }));
  }
  if (state) await writeState(root, { current: null, previous: null, pending: null, attempts: 0, failed: null, ...state });
  return root;
}

test('설치 위치: versions\\<판> 안에서 실행될 때만 자동 업데이트할 수 있는 설치본이다', () => {
  assert.equal(installRoot(join('/x', 'O4ORetailAgent', 'versions', '0.5.0')), join('/x', 'O4ORetailAgent'));
  assert.equal(installRoot(join('/x', 'O4ORetailAgent')), null);
  assert.equal(installRoot(join('/x', 'versions', 'latest')), null);
});

test('새 판 시작: 3번 안에 확정되지 않으면 이전 판으로 되돌리고 실패를 남긴다', async () => {
  const root = await fakeInstall(['0.5.0', '0.6.0'], { current: '0.5.0', pending: '0.6.0' });
  for (let i = 1; i <= PENDING_ATTEMPTS; i++) assert.deepEqual(await launchPlan(root), { version: '0.6.0', trial: true });
  assert.deepEqual(await launchPlan(root), { version: '0.5.0', trial: false });
  const s = await readState(root);
  assert.equal(s.pending, null);
  assert.equal(s.current, '0.5.0');
  assert.equal(s.failed.version, '0.6.0');
  assert.equal(s.failed.rolledBack, true);
  // 이전 판이 실패를 서버에 알리고, 같은 판은 6시간 동안 다시 받지 않는다
  assert.equal((await currentUpdateFailure(root)).version, '0.6.0');
  const at = Date.parse(s.failed.at);
  assert.equal(await updateBackoff('0.6.0', at + 60_000, root), true);
  assert.equal(await updateBackoff('0.6.0', at + 7 * 3600_000, root), false);
  assert.equal(await updateBackoff('0.7.0', at + 60_000, root), false);
  // 풀어 둔 폴더가 없는 새 판은 띄우지 않는다
  const broken = await fakeInstall(['0.5.0'], { current: '0.5.0', pending: '0.6.0' });
  assert.deepEqual(await launchPlan(broken), { version: '0.5.0', trial: false });
});

test('새 판 확정: 서버와 처음 통신에 성공하면 current 로 올리고 두 판만 남긴다', async () => {
  const root = await fakeInstall(['0.4.9', '0.5.0', '0.6.0'], { current: '0.5.0', previous: '0.4.9', pending: '0.6.0', attempts: 1 });
  assert.equal(await confirmRunning(root, '0.5.0'), false);
  assert.equal(await confirmRunning(root, '0.6.0'), true);
  const s = await readState(root);
  assert.deepEqual([s.current, s.previous, s.pending, s.attempts], ['0.6.0', '0.5.0', null, 0]);
  assert.deepEqual((await readdir(join(root, 'versions'))).sort(), ['0.5.0', '0.6.0']);
  assert.equal(await confirmRunning(root, '0.6.0'), false);
});

test('새 판 받아 두기: 판 번호가 맞지 않는 배포판은 지우고 실패한다', async () => {
  const root = await fakeInstall(['0.5.0', '0.6.0'], { current: '0.5.0' });
  await stageVersion(root, '0.6.0');
  assert.equal((await readState(root)).pending, '0.6.0');
  await writeFile(join(root, 'versions', '0.6.0', 'package.json'), JSON.stringify({ version: '0.6.1' }));
  await assert.rejects(stageVersion(root, '0.6.0'), /구성/);
  await assert.rejects(stat(join(root, 'versions', '0.6.0')));
});

test('업무 중에는 업데이트하지 않는다: 받은 업무·확인 대기·마지막 업무 뒤 3분 안이면 기다린다', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const keys = [publicKey.export({ format: 'der', type: 'spki' }).toString('base64')];
  const sha256 = 'a'.repeat(64);
  const update = { latestVersion: '9.0.0', downloadUrl: 'https://example.com/a.zip', sha256, signature: sign(null, releaseMessage('9.0.0', sha256), privateKey).toString('base64') };
  const root = await fakeInstall([AGENT_VERSION], { current: AGENT_VERSION });
  const now = Date.now();
  const d = (beat, o = {}) => updateDecision({ update, ...beat }, o.config ?? {}, { root, platform: 'win32', lastJobAt: 0, now, keys, ...o });
  assert.equal(await d({}), 'apply'); // 자동 업데이트는 기본으로 켜져 있다
  assert.equal(await d({ job: { id: 'j' } }), 'wait');
  assert.equal(await d({ hold: true }), 'wait');
  assert.equal(await d({}, { lastJobAt: now - UPDATE_QUIET_MS + 1000 }), 'wait');
  assert.equal(await d({}, { lastJobAt: now - UPDATE_QUIET_MS }), 'apply');
  // 끔·서명 없음·Windows 설치본 아님 → 알리기만
  assert.equal(await d({}, { config: { autoUpdate: false } }), 'notify');
  assert.equal(await d({}, { keys: [] }), 'notify');
  assert.equal(await d({}, { platform: 'linux' }), 'notify');
  assert.equal(await d({}, { root: null }), 'notify');
  assert.equal(await d({ update: { ...update, latestVersion: AGENT_VERSION } }), null);
  // 실패한 같은 판은 6시간 기다린다
  recordUpdateFailure('9.0.0', new Error('disk full'), new Date(now - 60_000));
  assert.equal(await d({}), 'wait');
  assert.ok(updateState.failed.message.length <= 300);
  updateState.failed = null;
});

test('heartbeat: 새 판이 통신에 성공하면 확정하고, 실패 기록을 서버에 알린다', async (t) => {
  const root = await fakeInstall(['0.4.0', AGENT_VERSION], { current: '0.4.0', pending: AGENT_VERSION, attempts: 1, failed: { version: '0.4.5', message: 'x', rolledBack: true, at: new Date().toISOString() } });
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    sent.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ job: null, pollAfterMs: 5000, update: null }), { status: 200 });
  });
  const r = await pollOnce({ server: 'https://example.com', folders: {} }, 'cred', () => {}, root);
  assert.equal(r.job, null);
  assert.equal(sent[0].updateError.version, '0.4.5');
  assert.equal((await readState(root)).current, AGENT_VERSION);
});

test('Windows PowerShell 5.1 이 한글을 바로 읽도록 스크립트는 UTF-8 BOM 으로 저장한다', async () => {
  const dir = new URL('../windows/', import.meta.url);
  const files = (await readdir(dir)).filter((f) => f.endsWith('.ps1'));
  assert.ok(files.includes('launcher.ps1') && files.includes('install.ps1') && files.includes('update.ps1'));
  for (const f of files) {
    const b = await readFile(new URL(f, dir));
    assert.deepEqual([...b.subarray(0, 3)], [0xef, 0xbb, 0xbf], f);
  }
  // 두 번 눌러 설치하는 파일·명령 도우미: cmd 는 한글을 잘못 읽을 수 있어 영문만 쓴다
  const install = await readFile(new URL('../install.cmd', import.meta.url), 'utf8');
  assert.match(install, /windows\\install\.ps1/);
  const keykit = new URL('../keykit/', import.meta.url);
  for (const t of [install, await readFile(new URL('o4o-agent.cmd', dir), 'utf8'), await readFile(new URL('make-signing-key.cmd', keykit), 'utf8')]) assert.match(t, /^[\x00-\x7f]*$/);
  assert.deepEqual([...(await readFile(new URL('make-signing-key.ps1', keykit))).subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  // PowerShell 5.1 은 외부 프로그램 인자 속 큰따옴표를 지워 node -p/-e 식이 깨진다(대표자 PC 에서 'split(.)' 오류) — node 버전은 --version 으로 읽는다
  const keykitPs1 = await readFile(new URL('make-signing-key.ps1', keykit), 'utf8');
  assert.doesNotMatch(keykitPs1, /\$node\s+-(p|e)\s/);
  assert.match(keykitPs1, /--version/);
  assert.match(keykitPs1, /저장소 전체 zip/);
});

test('배포판 번호(package.json)와 연결 프로그램이 알리는 번호가 같다', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.version, AGENT_VERSION);
});

test('등록 폴더를 열 수 없으면 별칭만 적은 PC_FOLDER_UNAVAILABLE(전체 경로·사용자 이름을 내보내지 않음)', async (t) => {
  t.mock.method(console, 'error', () => {});
  const gone = join(dir, 'SYNTX-사용자', '지워진 폴더');
  const cfg = { folders: { 거래처: gone } };
  for (const [kind, input] of [['files.list', { folder: '거래처' }], ['excel.read', { folder: '거래처', file: '발주.xlsx' }]]) {
    const e = await runTask(cfg, kind, input).then(() => null, (x) => x);
    assert.equal(e?.code, 'PC_FOLDER_UNAVAILABLE', kind);
    assert.match(e.message, /'거래처' 폴더를 열 수 없습니다/);
    assert.ok(!e.message.includes(gone) && !e.message.includes('SYNTX') && !e.message.includes(dir), e.message);
  }
});

test('알 수 없는 오류는 서버에 고정 안내만 보낸다(원문 경로는 PC 기록에만)', async (t) => {
  const sent = [];
  const logs = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const body = JSON.parse(init.body);
    sent.push({ url: String(url), body });
    if (String(url).endsWith('/heartbeat')) return new Response(JSON.stringify({ job: { id: 'j1', kind: 'excel.read', input: { folder: '상품', file: { path: `${dir}\\SYNTX 010-0000-1234` } } }, pollAfterMs: 1000, update: null }), { status: 200 });
    return new Response('{}', { status: 200 });
  });
  const r = await pollOnce({ server: 'https://example.com', folders: config.folders }, 'cred', (m) => logs.push(m), null);
  assert.equal(r.job.status, 'failed');
  const result = sent.find((s) => s.url.endsWith('/jobs/j1/result'));
  assert.equal(result.body.error.code, 'PC_TASK_FAILED');
  assert.equal(result.body.error.message, PC_TASK_FAILED_MESSAGE);
  assert.ok(!JSON.stringify(result.body).includes(dir));
  // 원문은 이 PC 기록에만
  assert.ok(logs.some((m) => m.includes('오류 원문')));
});
