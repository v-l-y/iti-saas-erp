import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new AppError(404, 'NOT_FOUND', `${what} not found`);
export const forbidden = (message = 'You do not have permission for this action') =>
  new AppError(403, 'FORBIDDEN', message);
export const unauthorized = (message = 'Sign in required') => new AppError(401, 'UNAUTHORIZED', message);

interface MysqlError {
  code?: string;
  errno?: number;
  sqlMessage?: string;
}

/**
 * Turn a database refusal into a clear API error. The schema enforces many rules with
 * CHECK constraints, unique keys and tenant foreign keys; the constraint name tells the
 * client which rule was broken.
 */
function fromMysql(err: MysqlError): AppError | null {
  const msg = err.sqlMessage ?? '';
  // MySQL 8: ER_CHECK_CONSTRAINT_VIOLATED (3819). MariaDB: 4025.
  if (err.errno === 3819 || err.errno === 4025) {
    const m = msg.match(/constraint [`']?(\w+)[`']?/i);
    return new AppError(422, 'RULE_VIOLATION', 'The data breaks a business rule', { constraint: m?.[1] ?? null });
  }
  if (err.errno === 1062) {
    const m = msg.match(/for key '(?:\w+\.)?(\w+)'/i);
    return new AppError(409, 'DUPLICATE', 'A record with these details already exists', { key: m?.[1] ?? null });
  }
  if (err.errno === 1452) {
    const m = msg.match(/CONSTRAINT [`'](\w+)[`']/i);
    const constraint = m?.[1] ?? null;
    const message = constraint?.endsWith('_district')
      ? 'The district does not belong to the selected state'
      : 'A referenced record does not exist, or belongs to another organization or institute';
    return new AppError(422, 'INVALID_REFERENCE', message, { constraint });
  }
  if (err.errno === 1451) {
    return new AppError(409, 'IN_USE', 'The record is in use and cannot be removed');
  }
  if (err.errno === 1292 || err.errno === 1366 || err.errno === 1264) {
    return new AppError(422, 'INVALID_VALUE', 'A value is not valid for its field');
  }
  if (err.errno === 1406) {
    return new AppError(422, 'TOO_LONG', 'A value is too long');
  }
  return null;
}

export function errorHandler(error: FastifyError | Error, request: FastifyRequest, reply: FastifyReply) {
  if (error instanceof AppError) {
    return reply.status(error.statusCode).send({ error: { code: error.code, message: error.message, details: error.details } });
  }
  if (error instanceof ZodError) {
    return reply.status(422).send({
      error: { code: 'VALIDATION', message: 'Invalid input', details: error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) },
    });
  }
  const mysql = fromMysql(error as MysqlError);
  if (mysql) {
    return reply.status(mysql.statusCode).send({ error: { code: mysql.code, message: mysql.message, details: mysql.details } });
  }
  const fe = error as FastifyError;
  if (fe.statusCode && fe.statusCode < 500) {
    return reply.status(fe.statusCode).send({ error: { code: fe.code ?? 'BAD_REQUEST', message: fe.message } });
  }
  request.log.error(error);
  return reply.status(500).send({ error: { code: 'INTERNAL', message: 'Something went wrong' } });
}
