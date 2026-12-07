import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/** 빌링키 저장용 AES-256-GCM. 키는 64자리 hex (BILLING_ENCRYPTION_KEY). */
export function createSecretBox(hexKey: string) {
  const key = Buffer.from(hexKey, 'hex');
  if (key.length !== 32) throw new Error('BILLING_ENCRYPTION_KEY 는 64자리 hex 여야 합니다');
  return {
    seal(plain: string) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
      return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), enc.toString('base64')].join('.');
    },
    open(sealed: string) {
      const [v, iv, tag, enc] = sealed.split('.');
      if (v !== 'v1' || !iv || !tag || !enc) throw new Error('알 수 없는 암호문 형식');
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
      decipher.setAuthTag(Buffer.from(tag, 'base64'));
      return Buffer.concat([decipher.update(Buffer.from(enc, 'base64')), decipher.final()]).toString('utf8');
    },
  };
}
export type SecretBox = ReturnType<typeof createSecretBox>;
