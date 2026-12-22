import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Config } from '../config.js';

export function fileSignature(fileId: number, expires: number, config: Config): string {
  return createHmac('sha256', config.FILE_SIGNING_SECRET).update(`${fileId}.${expires}`).digest('hex');
}

export function signedFileUrl(fileId: number, config: Config): { url: string; expires_at: string } {
  const expires = Math.floor(Date.now() / 1000) + config.FILE_URL_TTL_SECONDS;
  const signature = fileSignature(fileId, expires, config);
  return {
    url: `/files/${fileId}?expires=${expires}&signature=${signature}`,
    expires_at: new Date(expires * 1000).toISOString(),
  };
}

export function verifyFileSignature(fileId: number, expires: number, signature: string, config: Config): boolean {
  if (!Number.isInteger(fileId) || !Number.isInteger(expires) || expires < Math.floor(Date.now() / 1000)) return false;
  const expected = fileSignature(fileId, expires, config);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signature, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}
