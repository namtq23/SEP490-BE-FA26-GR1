import type { ErrorRequestHandler } from 'express';
import type { Logger } from 'pino';
import { AppError, isPgError, mapPgError } from '../errors/index.js';

interface BodyParserError {
  type: string;
  status?: number;
}

function isBodyParserError(err: unknown): err is BodyParserError {
  return typeof err === 'object' && err !== null && typeof (err as BodyParserError).type === 'string';
}

export function toAppError(err: unknown): AppError | undefined {
  if (err instanceof AppError) return err;
  if (isPgError(err)) return mapPgError(err);
  if (isBodyParserError(err)) {
    if (err.type === 'entity.parse.failed') return new AppError(400, 'VALIDATION_ERROR', 'JSON không hợp lệ');
    if (err.type === 'entity.too.large') return new AppError(413, 'INVALID_INPUT', 'Dữ liệu gửi lên quá lớn');
  }
  return undefined;
}

export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (err, req, res, _next) => {
    const appError = toAppError(err);
    const log = req.log ?? logger;
    if (!appError || appError.statusCode >= 500) log.error({ err }, 'Unhandled error');
    else log.debug({ code: appError.code, msg: appError.message }, 'Request failed');

    const statusCode = appError?.statusCode ?? 500;
    res.status(statusCode).json({
      statusCode,
      code: appError?.code ?? 'INTERNAL_ERROR',
      message: appError?.message ?? 'Lỗi hệ thống, vui lòng thử lại sau',
      details: appError?.details,
      requestId: req.id ? String(req.id) : undefined,
    });
  };
}
