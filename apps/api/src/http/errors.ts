import type { ApiError } from '@o4o-retail/shared';
import type { FastifyError, FastifyInstance } from 'fastify';
import { ZodError } from 'zod';

export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly nextAction?: string,
  ) {
    super(message);
  }
}

export const unauthorized = () =>
  new AppError(401, 'UNAUTHENTICATED', '로그인이 필요합니다.', '로그인한 뒤 다시 시도하세요.');
export const forbidden = (message = '이 작업을 할 권한이 없습니다.', nextAction?: string) =>
  new AppError(403, 'FORBIDDEN', message, nextAction);
export const notFound = (what: string) => new AppError(404, 'NOT_FOUND', `${what}을(를) 찾을 수 없습니다.`);
export const conflict = (code: string, message: string, nextAction?: string) =>
  new AppError(409, code, message, nextAction);
export const badRequest = (code: string, message: string, nextAction?: string) =>
  new AppError(400, code, message, nextAction);

function body(code: string, message: string, nextAction?: string): ApiError {
  return { error: nextAction ? { code, message, nextAction } : { code, message } };
}

export function registerErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((err: FastifyError | Error, request, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send(body(err.code, err.message, err.nextAction));
    }
    if (err instanceof ZodError) {
      const fields = err.issues.map((i) => `${i.path.join('.') || '(본문)'}: ${i.message}`).join('; ');
      return reply.status(400).send(body('INVALID_INPUT', `입력값을 확인하세요. ${fields}`));
    }
    const status = (err as FastifyError).statusCode;
    if (status && status >= 400 && status < 500) {
      return reply.status(status).send(body('BAD_REQUEST', err.message));
    }
    request.log.error({ err }, 'unhandled error');
    return reply.status(500).send(body('INTERNAL', '처리 중 오류가 발생했습니다.', '잠시 후 다시 시도하세요.'));
  });
}
