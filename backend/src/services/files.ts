import { createHmac, timingSafeEqual } from 'node:crypto';
import { sep } from 'node:path';
import type { Config } from '../config.js';

export function fileSignature(fileId: number, expires: number, config: Config): string {
  return createHmac('sha256', config.FILE_SIGNING_SECRET).update(`${fileId}.${expires}`).digest('hex');
}

/** The type of an accepted upload, read from its first bytes; null for anything else. */
export function detectFileType(content: Buffer): 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (content.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff) return 'image/jpeg';
  if (content.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (content.subarray(0, 4).toString('latin1') === 'RIFF' && content.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

export function isInside(root: string, path: string): boolean {
  return path.startsWith(root + sep);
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
