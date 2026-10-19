import { describe, expect, it } from 'vitest';
import { isPgError, mapPgError } from './pg-error-mapper.js';

const pg = (code: string, message = 'msg', extra: object = {}) => ({
  code,
  message,
  severity: 'ERROR',
  ...extra,
});

describe('mapPgError', () => {
  it('maps RAISE EXCEPTION (P0001) to 422 BUSINESS_RULE keeping the Vietnamese DB message', () => {
    const e = mapPgError(pg('P0001', 'Hiệu lực giá 2026-01-01 – 2028-01-01 vượt hiệu lực hợp đồng'));
    expect(e).toMatchObject({ statusCode: 422, code: 'BUSINESS_RULE' });
    expect(e?.message).toContain('vượt hiệu lực hợp đồng');
  });

  it.each([
    ['23505', 409, 'UNIQUE_VIOLATION'],
    ['23503', 409, 'FOREIGN_KEY_VIOLATION'],
    ['23514', 422, 'CONSTRAINT_VIOLATION'],
    ['23502', 422, 'CONSTRAINT_VIOLATION'],
    ['22P02', 400, 'INVALID_INPUT'],
    ['P0002', 404, 'NOT_FOUND'],
  ])('maps %s to %i %s', (code, status, appCode) => {
    expect(mapPgError(pg(code))).toMatchObject({ statusCode: status, code: appCode });
  });

  it.each([
    ['23503', 'hotel_supplier_id_supplier_category_fkey'],
    ['23503', 'fk_hotel_supplier_category'],
    ['23514', 'hotel_supplier_category_check'],
  ])('maps %s on %s (NCC sai loại, BE-SUP-14) to 422 BUSINESS_RULE', (code, constraint) => {
    expect(mapPgError(pg(code, 'x', { constraint, table: 'hotel' }))).toMatchObject({
      statusCode: 422,
      code: 'BUSINESS_RULE',
      details: { constraint, table: 'hotel' },
    });
  });

  it('does not leak SQL details and returns undefined for system errors', () => {
    const e = mapPgError(
      pg('23505', 'duplicate key value violates unique constraint "x"', { constraint: 'x' }),
    );
    expect(e?.message).not.toContain('duplicate key');
    expect(e?.details).toEqual({ constraint: 'x', table: undefined });
    expect(mapPgError(pg('42P01'))).toBeUndefined();
  });

  it('recognises pg errors only', () => {
    expect(isPgError(pg('23505'))).toBe(true);
    expect(isPgError(new Error('x'))).toBe(false);
  });
});
