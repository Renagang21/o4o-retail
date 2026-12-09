import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { RELEASE_PUBLIC_KEYS, downloadVerified, isOlder, recordUpdateFailure, releaseMessage, runTask, signatureValid, updateBackoff, updateOutcome, updateState } from '../agent.mjs';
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

test('창 요소 보기: 비밀번호 칸 이름은 비우고, 종류로 거른다', async () => {
  const win = fakeWindows([{ hwnd: '11', process: 'PosMain', title: '포스', owned: false, foreground: false }]);
  const all = await runTask(posConfig, 'window.elements', { program: '포스' }, { windows: win });
  assert.equal(all.total, 3);
  assert.deepEqual(all.elements[1], { type: 'Edit', name: '', automationId: 'txtPw', enabled: true, password: true });
  const buttons = await runTask(posConfig, 'window.elements', { program: '포스', type: 'Button' }, { windows: win });
  assert.deepEqual(buttons.elements.map((e) => e.name), ['판매 등록']);
});

test('창 요소 누르기·입력: 앞에 있을 때만, 대상이 있어야 하고, 입력 글자는 결과에 싣지 않는다', async () => {
  const win = fakeWindows([{ hwnd: '11', process: 'PosMain', title: '포스', owned: false, foreground: false }]);
  await assert.rejects(runTask(posConfig, 'window.invoke', { program: '포스', name: '판매 등록', action: 'invoke' }, { windows: win }), { code: 'PC_WINDOW_NOT_FOREGROUND' });
  await runTask(posConfig, 'window.focus', { program: '포스' }, { windows: win });
  await assert.rejects(runTask(posConfig, 'window.invoke', { program: '포스', action: 'invoke' }, { windows: win }), { code: 'PC_ELEMENT_TARGET' });
  await assert.rejects(runTask(posConfig, 'window.invoke', { program: '포스', automationId: 'txtCode', action: 'set' }, { windows: win }), { code: 'PC_INPUT_TEXT' });
  const set = await runTask(posConfig, 'window.invoke', { program: '포스', automationId: 'txtCode', type: 'Edit', action: 'set', text: '8801234567893' }, { windows: win });
  assert.deepEqual(set, { program: '포스', done: 'set', type: 'Edit', typedLength: 13 });
  assert.ok(!JSON.stringify(set).includes('8801234567893'));
  assert.equal((await runTask(posConfig, 'window.invoke', { program: '포스', name: '판매 등록', action: 'invoke' }, { windows: win })).done, 'invoke');
  await assert.rejects(runTask(posConfig, 'window.invoke', { program: '포스', name: '없는 단추', action: 'invoke' }, { windows: win }), { code: 'PC_ELEMENT_NOT_FOUND' });
  const login = fakeWindows([{ hwnd: '11', process: 'PosMain', title: '포스 로그인', owned: false, foreground: true }]);
  await assert.rejects(runTask(posConfig, 'window.invoke', { program: '포스', name: '확인', action: 'invoke' }, { windows: login }), { code: 'PC_USER_ACTION_REQUIRED' });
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
