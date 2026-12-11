import { crc32, deflateRawSync } from 'node:zlib';

/*
 * 외부 라이브러리 없이 만드는 ZIP(자료 묶음 내려받기용).
 * - 파일을 하나씩 받아 바로 내보내므로 전체를 메모리에 올리지 않는다(한 번에 한 파일만).
 * - 글(CSV·안내문)은 압축(deflate), 사진처럼 이미 압축된 파일은 그대로(store) 담는다.
 * - 파일 이름은 UTF-8(일반 목적 비트 11). ZIP64 는 쓰지 않으므로 전체 4GB·65,535개 미만이어야 한다.
 */

export interface ZipEntry {
  name: string;
  data: Buffer;
  /** 글이면 true(압축), 사진 등은 false */
  compress?: boolean;
  modified?: Date;
}

export const ZIP_MAX_BYTES = 0xffff_fffe;
export const ZIP_MAX_FILES = 0xfffe;

function dosTime(d: Date) {
  // ZIP 은 지역 시각을 적는다. 한국 시각으로 적는다.
  const k = new Date(d.getTime() + 9 * 3_600_000); // 한국 시각(time.ts 와 같은 값)
  const time = (k.getUTCHours() << 11) | (k.getUTCMinutes() << 5) | Math.floor(k.getUTCSeconds() / 2);
  const date = ((Math.max(k.getUTCFullYear(), 1980) - 1980) << 9) | ((k.getUTCMonth() + 1) << 5) | k.getUTCDate();
  return { time, date };
}

/** 항목을 차례로 받아 ZIP 바이트 조각을 차례로 내보낸다 */
export async function* zipStream(entries: AsyncIterable<ZipEntry>): AsyncGenerator<Buffer> {
  const central: Buffer[] = [];
  let offset = 0;
  let count = 0;
  for await (const e of entries) {
    if (count >= ZIP_MAX_FILES) throw new Error('zip: too many files');
    const name = Buffer.from(e.name.replace(/\\/g, '/'), 'utf8');
    const crc = crc32(e.data);
    const body = e.compress ? deflateRawSync(e.data) : e.data;
    const method = e.compress ? 8 : 0;
    if (offset + 30 + name.length + body.length > ZIP_MAX_BYTES) throw new Error('zip: too large');
    const { time, date } = dosTime(e.modified ?? new Date());

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // 필요한 판
    local.writeUInt16LE(0x0800, 6); // UTF-8 이름
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(e.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);

    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4); // 만든 판
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(method, 10);
    cen.writeUInt16LE(time, 12);
    cen.writeUInt16LE(date, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(body.length, 20);
    cen.writeUInt32LE(e.data.length, 24);
    cen.writeUInt16LE(name.length, 28);
    // 30 추가필드, 32 설명, 34 디스크, 36 내부속성, 38 외부속성 = 0
    cen.writeUInt32LE(offset, 42);
    central.push(cen, name);

    yield Buffer.concat([local, name]);
    yield body;
    offset += 30 + name.length + body.length;
    count += 1;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  yield dir;
  yield end;
}

/** 같은 묶음 안에서 겹치지 않고 ZIP 에 쓸 수 있는 파일 이름으로 바꾼다 */
export function zipNamer() {
  const used = new Set<string>();
  return (folder: string, raw: string) => {
    const clean = raw.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+/, '_').slice(0, 120) || 'file';
    const dot = clean.lastIndexOf('.');
    const [base, ext] = dot > 0 ? [clean.slice(0, dot), clean.slice(dot)] : [clean, ''];
    let name = `${folder}/${clean}`;
    for (let i = 2; used.has(name); i++) name = `${folder}/${base}(${i})${ext}`;
    used.add(name);
    return name;
  };
}
