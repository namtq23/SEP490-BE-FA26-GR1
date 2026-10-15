import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';

const HEADER = 'x-request-id';
const SAFE_ID = /^[\w.-]{1,100}$/;

/** Lấy x-request-id từ client (nếu hợp lệ) hoặc sinh mới; trả lại trong response header. */
export function requestId(): RequestHandler {
  return (req, res, next) => {
    const incoming = req.get(HEADER);
    const id = incoming && SAFE_ID.test(incoming) ? incoming : randomUUID();
    req.id = id;
    res.setHeader(HEADER, id);
    next();
  };
}
