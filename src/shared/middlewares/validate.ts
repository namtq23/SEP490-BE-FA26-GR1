import type { RequestHandler } from 'express';
import type { z } from 'zod';
import { ValidationError } from '../errors/index.js';

export interface RequestSchemas {
  params?: z.ZodType;
  query?: z.ZodType;
  body?: z.ZodType;
}

export interface ValidatedInput {
  params: unknown;
  query: unknown;
  body: unknown;
}

/** Parse params/query/body bằng zod; kết quả (đã coerce/default) nằm ở req.validated. */
export function validate(schemas: RequestSchemas): RequestHandler {
  return (req, _res, next) => {
    const out: ValidatedInput = { params: req.params, query: req.query, body: req.body };
    const issues: { location: string; path: string; message: string }[] = [];
    for (const location of ['params', 'query', 'body'] as const) {
      const schema = schemas[location];
      if (!schema) continue;
      const result = schema.safeParse(req[location] ?? (location === 'body' ? undefined : {}));
      if (result.success) out[location] = result.data;
      else
        for (const i of result.error.issues)
          issues.push({ location, path: i.path.join('.'), message: i.message });
    }
    if (issues.length > 0) throw new ValidationError(undefined, issues);
    req.validated = out;
    next();
  };
}
