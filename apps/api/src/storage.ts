import { Readable } from 'node:stream';
import { Storage } from '@google-cloud/storage';
import { AppError } from './http/errors.js';

/*
 * 파일 저장소 (약국 O4O 의 GCS 사용 방식 계승).
 * - 거래명세서 사진: 비공개 버킷. 응답은 API 가 권한 확인 후 흘려보낸다 (private, no-store).
 * - 콘텐츠 이미지: 공개 콘텐츠 버킷. 화면에는 여전히 /pub/m/:id 로만 노출한다 (CSP img-src 'self').
 * - DB 에는 소유 사업체·크기·해시·저장 키만 둔다.
 * - 인증은 ADC(실행 환경의 서비스 계정). 키 파일·키 값을 환경변수에 두지 않는다.
 * 버킷이 설정되지 않은 개발 환경에서는 파일을 지금처럼 DB(bytea)에 둔다. 저장소 구현은 GCS 하나뿐이고,
 * 메모리 구현은 시험용이다.
 */

export type BucketKind = 'private' | 'public';

export interface FileStore {
  readonly kind: 'gcs' | 'memory';
  put(bucket: BucketKind, key: string, bytes: Buffer, opts: { contentType: string; metadata: Record<string, string> }): Promise<void>;
  /** 없으면 null */
  get(bucket: BucketKind, key: string): Promise<Buffer | null>;
  /** 큰 파일을 메모리에 올리지 않고 흘려보낸다. 없으면 null */
  open(bucket: BucketKind, key: string): Promise<{ size: number; stream: Readable } | null>;
  /** 이미 없으면 성공으로 본다 */
  remove(bucket: BucketKind, key: string): Promise<void>;
  /** 이 접두어 아래 키 목록 (점검·정리용) */
  list(bucket: BucketKind, prefix: string): Promise<string[]>;
}

export function createGcsStore(buckets: { private: string; public: string }): FileStore {
  const storage = new Storage();
  const b = (k: BucketKind) => storage.bucket(buckets[k]);
  const code = (e: unknown) => (e as { code?: number }).code;
  return {
    kind: 'gcs',
    async put(bucket, key, bytes, { contentType, metadata }) {
      await b(bucket)
        .file(key)
        .save(bytes, {
          resumable: false,
          // 같은 키를 덮어쓰지 않는다
          preconditionOpts: { ifGenerationMatch: 0 },
          metadata: {
            contentType,
            cacheControl: bucket === 'private' ? 'private, no-store' : 'public, max-age=31536000, immutable',
            metadata,
          },
        });
    },
    async get(bucket, key) {
      try {
        const [buf] = await b(bucket).file(key).download();
        return buf;
      } catch (e) {
        if (code(e) === 404) return null;
        throw e;
      }
    },
    async open(bucket, key) {
      const file = b(bucket).file(key);
      try {
        const [meta] = await file.getMetadata();
        return { size: Number(meta.size ?? 0), stream: file.createReadStream({ validation: false }) };
      } catch (e) {
        if (code(e) === 404) return null;
        throw e;
      }
    },
    async remove(bucket, key) {
      try {
        await b(bucket).file(key).delete();
      } catch (e) {
        if (code(e) !== 404) throw e;
      }
    },
    async list(bucket, prefix) {
      const [files] = await b(bucket).getFiles({ prefix });
      return files.map((f) => f.name);
    },
  };
}

/** 시험용 */
export function createMemoryStore(): FileStore & { objects: Map<string, { bytes: Buffer; contentType: string; metadata: Record<string, string> }>; failNextRemove?: boolean } {
  const objects = new Map<string, { bytes: Buffer; contentType: string; metadata: Record<string, string> }>();
  const store = {
    kind: 'memory' as const,
    objects,
    failNextRemove: false,
    async put(bucket: BucketKind, key: string, bytes: Buffer, opts: { contentType: string; metadata: Record<string, string> }) {
      const k = `${bucket}/${key}`;
      if (objects.has(k)) throw Object.assign(new Error('exists'), { code: 412 });
      objects.set(k, { bytes: Buffer.from(bytes), ...opts });
    },
    async get(bucket: BucketKind, key: string) {
      return objects.get(`${bucket}/${key}`)?.bytes ?? null;
    },
    async open(bucket: BucketKind, key: string) {
      const o = objects.get(`${bucket}/${key}`);
      return o ? { size: o.bytes.length, stream: Readable.from([o.bytes]) } : null;
    },
    async remove(bucket: BucketKind, key: string) {
      if (store.failNextRemove) {
        store.failNextRemove = false;
        throw Object.assign(new Error('unavailable'), { code: 503 });
      }
      objects.delete(`${bucket}/${key}`);
    },
    async list(bucket: BucketKind, prefix: string) {
      return [...objects.keys()].filter((k) => k.startsWith(`${bucket}/${prefix}`)).map((k) => k.slice(bucket.length + 1));
    },
  };
  return store;
}

/** 저장 키: 사업체별 접두어로 나눠 두어 해지 시 한 번에 지울 수 있게 한다 */
export const tradePhotoKey = (orgId: string, documentId: string, photoId: string) => `orgs/${orgId}/trade-documents/${documentId}/${photoId}`;
export const contentAssetKey = (orgId: string, assetId: string) => `orgs/${orgId}/content-assets/${assetId}`;
export const orgPrefix = (orgId: string) => `orgs/${orgId}/`;

/**
 * 파일을 먼저 저장하고 DB 기록을 남긴다. DB 기록이 실패하면 저장한 파일을 지운다.
 * (순서가 반대면 DB 에는 있는데 파일이 없는 행이 생긴다.)
 */
export async function putThenRecord<T>(files: FileStore, bucket: BucketKind, key: string, bytes: Buffer, opts: { contentType: string; metadata: Record<string, string> }, record: () => Promise<T>): Promise<T> {
  await files.put(bucket, key, bytes, opts);
  try {
    return await record();
  } catch (e) {
    await files.remove(bucket, key).catch(() => undefined);
    throw e;
  }
}

/** 이미지 형식 판별(머리 바이트). 받는 쪽이 보낸 형식을 믿지 않는다 */
export function sniffImage(b: Buffer): string | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)
    return 'image/jpeg';
  if (
    b.length > 8 &&
    b
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return 'image/png';
  if (
    b.length > 12 &&
    b.toString('ascii', 0, 4) === 'RIFF' &&
    b.toString('ascii', 8, 12) === 'WEBP'
  )
    return 'image/webp';
  return null;
}

export const storageUnavailable = () =>
  new AppError(503, 'MEDIA_STORAGE_UNAVAILABLE', '이미지 저장소에 연결하지 못했습니다.', '잠시 후 다시 시도하세요. 계속되면 운영자에게 알려 주세요.');

/** 이미지 원본 바이트: 저장소에 있으면 저장소에서, 옮기기 전 행이면 DB 에서 */
export async function readAssetBytes(files: FileStore | null, a: { bytes: Buffer | null; storageKey: string | null }) {
  if (a.storageKey) {
    if (!files) throw storageUnavailable();
    return files.get('public', a.storageKey);
  }
  return a.bytes;
}
