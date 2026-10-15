import type { RequestHandler } from 'express';
import { AppError } from '../errors/index.js';

export function notFound(): RequestHandler {
  return (req) => {
    throw new AppError(404, 'NOT_FOUND', `Không có endpoint ${req.method} ${req.path}`);
  };
}
