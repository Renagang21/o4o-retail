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
