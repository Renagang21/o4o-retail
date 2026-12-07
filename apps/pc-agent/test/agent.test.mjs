import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runTask } from '../agent.mjs';
import { makeXlsx } from './xlsx.mjs';

const dir = await mkdtemp(join(tmpdir(), 'agent-'));
await writeFile(join(dir, '상품.xlsx'), makeXlsx([['바코드', '상품명', '재고'], ['8801234567893', '예시 수분크림', 12], ['8809876543210', '예시 핸드크림', 3]]));
await writeFile(join(dir, 'old.xls'), 'x');
const config = { folders: { 상품: dir }, programs: {} };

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
  await assert.rejects(runTask(config, 'program.run', { program: '없음' }), { code: 'PC_PROGRAM_UNKNOWN' });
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
  };
}
const posConfig = { folders: {}, programs: { 포스: 'C:\\POS\\PosMain.exe' } };

test('창 확인은 창 제목·내용 없이 있음·개수·앞에 있는지만 알린다', async () => {
  const win = fakeWindows([
    { hwnd: '11', process: 'PosMain', title: '포스 - 홍길동 매장', minimized: false, owned: false, foreground: false },
    { hwnd: '12', process: 'notepad', title: '메모', minimized: false, owned: false, foreground: true },
  ]);
  const r = await runTask(posConfig, 'window.check', { program: '포스' }, { windows: win });
  assert.deepEqual(r, { program: '포스', found: true, windowCount: 1, foreground: false, minimized: false, dialogOpen: false });
  assert.ok(!JSON.stringify(r).includes('홍길동'));
});

test('창 앞으로 → 입력. 앞에 없으면 입력하지 않고, 입력 글자는 결과에 싣지 않는다', async () => {
  const win = fakeWindows([{ hwnd: '11', process: 'posmain', title: '포스', minimized: true, owned: false, foreground: false }]);
  await assert.rejects(runTask(posConfig, 'window.input', { program: '포스', action: 'key', key: 'ENTER' }, { windows: win }), { code: 'PC_WINDOW_NOT_FOREGROUND' });
  assert.equal(win.calls.length, 0);
  assert.deepEqual(await runTask(posConfig, 'window.focus', { program: '포스' }, { windows: win }), { program: '포스', activated: true });
  const typed = await runTask(posConfig, 'window.input', { program: '포스', action: 'type', text: '수분크림' }, { windows: win });
  assert.deepEqual(typed, { program: '포스', done: 'type', typedLength: 4 });
  await runTask(posConfig, 'window.input', { program: '포스', action: 'click', x: 0.5, y: 0.1 }, { windows: win });
  assert.deepEqual(win.calls.at(-1), ['input', '11', { action: 'click', x: 0.5, y: 0.1 }]);
  await assert.rejects(runTask(posConfig, 'window.input', { program: '포스', action: 'key', key: 'F5' }, { windows: win }), { code: 'PC_INPUT_KEY' });
  await assert.rejects(runTask(posConfig, 'window.input', { program: '포스', action: 'type', text: 'a\nb' }, { windows: win }), { code: 'PC_INPUT_TEXT' });
  await assert.rejects(runTask(posConfig, 'window.input', { program: '포스', action: 'click', x: 2, y: 0 }, { windows: win }), { code: 'PC_INPUT_OUT_OF_BOUNDS' });
});

test('대화상자·로그인 창·창 여러 개·없는 창은 사람에게 넘긴다', async () => {
  const dialog = fakeWindows([
    { hwnd: '11', process: 'PosMain', title: '포스', owned: false, foreground: true },
    { hwnd: '13', process: 'PosMain', title: '저장하시겠습니까?', owned: true, foreground: false },
  ]);
  await assert.rejects(runTask(posConfig, 'window.input', { program: '포스', action: 'key', key: 'ENTER' }, { windows: dialog }), { code: 'PC_USER_ACTION_REQUIRED' });
  const login = fakeWindows([{ hwnd: '11', process: 'PosMain', title: '포스 로그인', owned: false, foreground: true }]);
  await assert.rejects(runTask(posConfig, 'window.input', { program: '포스', action: 'type', text: 'abc' }, { windows: login }), { code: 'PC_USER_ACTION_REQUIRED' });
  assert.equal(login.calls.length, 0);
  const two = fakeWindows([
    { hwnd: '11', process: 'PosMain', title: '포스 1', owned: false },
    { hwnd: '14', process: 'PosMain', title: '포스 2', owned: false },
  ]);
  await assert.rejects(runTask(posConfig, 'window.focus', { program: '포스' }, { windows: two }), { code: 'PC_WINDOW_AMBIGUOUS' });
  await assert.rejects(runTask(posConfig, 'window.focus', { program: '포스' }, { windows: fakeWindows([]) }), { code: 'PC_WINDOW_NOT_FOUND' });
  await assert.rejects(runTask(posConfig, 'window.check', { program: '없음' }, { windows: fakeWindows([]) }), { code: 'PC_PROGRAM_UNKNOWN' });
});

test('Windows 가 아니면 실제 창 도구를 쓰지 않는다', { skip: process.platform === 'win32' }, async () => {
  await assert.rejects(runTask(posConfig, 'window.check', { program: '포스' }), { code: 'PC_PLATFORM_UNSUPPORTED' });
});
