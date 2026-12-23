import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Config } from '../config.js';
import { AppError, notFound } from '../errors.js';
import { isInside, verifyFileSignature } from '../services/files.js';

const params = z.object({
  fileId: z.coerce.number().int().positive(),
});
const query = z.object({
  expires: z.coerce.number().int(),
  signature: z.string().min(10).max(128),
});

/** Serve a stored document only through a short-lived HMAC-signed URL minted after an API permission check. */
export function fileRoutes(app: FastifyInstance, config: Config) {
  app.get('/files/:fileId', async (request, reply) => {
    const { fileId } = params.parse(request.params);
    const { expires, signature } = query.parse(request.query);
    if (!verifyFileSignature(fileId, expires, signature, config)) {
      throw new AppError(403, 'INVALID_SIGNATURE', 'This file link is invalid or has expired');
    }
    const file = await app.db
      .selectFrom('files')
      .select(['storage_key', 'original_name', 'mime_type', 'deleted_at'])
      .where('id', '=', fileId)
      .executeTakeFirst();
    if (!file || file.deleted_at !== null) throw notFound('File');
    const root = resolve(config.UPLOAD_DIR);
    const path = resolve(join(root, file.storage_key));
    if (!isInside(root, path)) throw notFound('File');
    let content: Buffer;
    try {
      content = await readFile(path);
    } catch {
      throw notFound('File');
    }
    // Header values allow only ASCII, so a Hindi name goes in filename* (RFC 5987) with a plain fallback.
    const plainName = file.original_name.replace(/[^\x20-\x7e]|["\\]/g, '_');
    const encodedName = encodeURIComponent(file.original_name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    return reply
      .header('Content-Type', file.mime_type)
      .header('Content-Disposition', `inline; filename="${plainName}"; filename*=UTF-8''${encodedName}`)
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'private, no-store')
      .send(content);
  });
}
