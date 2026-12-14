import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { AGENT_VERSION, RELEASE_PUBLIC_KEYS, downloadVerified, isOlder, recordUpdateFailure, releaseMessage, runTask, signatureValid, updateBackoff, updateOutcome, updateState } from '../agent.mjs';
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
  // 공개키가 없는 판은 업데이트하지 않는다(지금 배포판)
  assert.equal(RELEASE_PUBLIC_KEYS.length, 0);
  await assert.rejects(downloadVerified(good, fake), /공개키/);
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
});

test('업데이트 실패 복구: 되돌림 결과를 알리고, 같은 판은 6시간 동안 다시 시도하지 않는다', () => {
  assert.deepEqual(updateOutcome({ updated: true }, '0.4.0'), { updated: true });
  assert.throws(() => updateOutcome({ error: 'disk full', rolledBack: true }, '0.4.0'), (e) => e.rolledBack === true && /되돌렸습니다/.test(e.message));
  assert.throws(() => updateOutcome({ error: 'locked', rolledBack: false, backup: 'C:\\tmp\\b' }, '0.4.0'), (e) => e.rolledBack === false && /새로 받아/.test(e.message));
  assert.throws(() => updateOutcome({ error: 'ZIP_LAYOUT' }, '0.4.0'), (e) => e.rolledBack === null);

  const at = new Date('2026-12-09T00:00:00Z');
  try {
    updateOutcome({ error: 'disk full', rolledBack: true }, '0.4.0');
  } catch (e) {
    recordUpdateFailure('0.4.0', e, at);
  }
  assert.equal(updateState.failed.version, '0.4.0');
  assert.equal(updateState.failed.rolledBack, true);
  assert.ok(updateState.failed.message.length <= 300);
  assert.equal(updateBackoff('0.4.0', at.getTime() + 60_000), true);
  assert.equal(updateBackoff('0.4.0', at.getTime() + 7 * 3600_000), false);
  assert.equal(updateBackoff('0.5.0', at.getTime() + 60_000), false);
  updateState.failed = null;
});

test('배포판 번호(package.json)와 연결 프로그램이 알리는 번호가 같다', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.version, AGENT_VERSION);
});
