import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { z } from '../../docs/zod.js';
import { ForbiddenError, UnauthorizedError, ValidationError } from '../errors/index.js';
import { requirePermission } from './require-permission.js';
import { validate } from './validate.js';

const res = {} as Response;
const reqWith = (props: Partial<Request>) => props as Request;

describe('requirePermission', () => {
  const user = { id: 1, employeeCode: 'U1', permissions: new Set(['quotation.view']) };

  it('passes when the user has any of the listed permissions', () => {
    const next = vi.fn();
    requirePermission('quotation.manage', 'quotation.view')(reqWith({ user }), res, next as NextFunction);
    expect(next).toHaveBeenCalledOnce();
  });

  it('throws Forbidden when none match and Unauthorized without a user', () => {
    expect(() => requirePermission('quotation.manage')(reqWith({ user }), res, vi.fn())).toThrow(
      ForbiddenError,
    );
    expect(() => requirePermission('quotation.manage')(reqWith({}), res, vi.fn())).toThrow(UnauthorizedError);
  });
});

describe('validate', () => {
  const schemas = {
    params: z.object({ id: z.coerce.number().int().positive() }),
    body: z.object({ name: z.string().min(1) }),
  };

  it('stores coerced values on req.validated', () => {
    const req = reqWith({ params: { id: '7' }, query: {}, body: { name: 'A' } });
    const next = vi.fn();
    validate(schemas)(req, res, next as NextFunction);
    expect(req.validated).toMatchObject({ params: { id: 7 }, body: { name: 'A' } });
    expect(next).toHaveBeenCalledOnce();
  });

  it('collects issues from every location', () => {
    const req = reqWith({ params: { id: 'x' }, query: {}, body: {} });
    try {
      validate(schemas)(req, res, vi.fn());
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ValidationError);
      expect((e as ValidationError).details).toHaveLength(2);
    }
  });
});
