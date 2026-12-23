import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { connect } from 'node:net';
import { extname, join, resolve, sep } from 'node:path';
import type { Config } from '../config.js';
import { AppError } from '../errors.js';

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

const SCAN_TIMEOUT_MS = 30_000;

/**
 * Ask clamd (ClamAV) about a file: its INSTREAM command over a Unix socket path or host:port. Without an answer
 * the upload is refused, so a stopped scanner does not let files through unseen.
 */
async function findVirus(address: string, content: Buffer): Promise<boolean> {
  const unavailable = () => new AppError(503, 'SCANNER_UNAVAILABLE', 'The virus scanner does not answer; try again later');
  const answer = await new Promise<string>((resolveAnswer, reject) => {
    const [host, port] = address.split(':');
    const socket = address.startsWith('/') ? connect(address) : connect(Number(port), host!);
    let text = '';
    socket.setTimeout(SCAN_TIMEOUT_MS, () => socket.destroy(new Error('timeout')));
    socket.on('data', (chunk) => { text += chunk.toString('latin1'); });
    socket.on('error', reject);
    socket.on('close', () => resolveAnswer(text));
    const size = Buffer.alloc(4);
    size.writeUInt32BE(content.length);
    socket.write(Buffer.concat([Buffer.from('zINSTREAM\0'), size, content, Buffer.alloc(4)]));
  }).catch(() => { throw unavailable(); });
  if (/ FOUND/.test(answer)) return true;
  if (/ OK/.test(answer)) return false;
  throw unavailable();
}

export function isInside(root: string, path: string): boolean {
  return path.startsWith(root + sep);
}

/** Route body limit for a base64 upload of the largest accepted file. */
export const uploadBodyLimit = (config: Config) => Math.ceil(config.MAX_UPLOAD_BYTES * 1.4) + 16 * 1024;

/**
 * Check an upload and write it to the upload folder. Returns the columns of its `files` row.
 * The stored type comes from the content: the file is later shown in the browser from our own address.
 */
export async function storeUpload(config: Config, folder: string, originalName: string, contentBase64: string) {
  const content = Buffer.from(contentBase64, 'base64');
  if (content.length === 0) throw new AppError(422, 'EMPTY_FILE', 'The uploaded file is empty');
  if (content.length > config.MAX_UPLOAD_BYTES) throw new AppError(422, 'FILE_TOO_LARGE', `Files are limited to ${config.MAX_UPLOAD_BYTES} bytes`);
  const mimeType = detectFileType(content);
  if (!mimeType) throw new AppError(422, 'UNSUPPORTED_FILE_TYPE', 'Upload a PDF, JPEG, PNG or WEBP file');
  if (config.CLAMAV_ADDRESS && (await findVirus(config.CLAMAV_ADDRESS, content))) throw new AppError(422, 'VIRUS_FOUND', 'The virus scanner refused this file');
  const sha256 = createHash('sha256').update(content).digest('hex');
  const safeExt = extname(originalName).replace(/[^.A-Za-z0-9]/g, '').slice(0, 12);
  const storageKey = `${folder}/${sha256}-${randomUUID()}${safeExt}`;
  const root = resolve(config.UPLOAD_DIR);
  const diskPath = resolve(join(root, storageKey));
  if (!isInside(root, diskPath)) throw new AppError(422, 'INVALID_FILE_NAME', 'Invalid file name');
  await mkdir(resolve(diskPath, '..'), { recursive: true });
  await writeFile(diskPath, content);
  return { storage_key: storageKey, original_name: originalName, mime_type: mimeType, size_bytes: content.length, sha256 };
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
