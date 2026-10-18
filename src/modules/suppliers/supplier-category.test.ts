import { describe, expect, it, vi } from 'vitest';
import { fakeDb } from '../../../test/helpers/fakes.js';
import { NotFoundError } from '../../shared/errors/index.js';
import { requireSupplierOfCategory } from './supplier-category.js';

const repo = (row: unknown) => ({ findById: vi.fn().mockResolvedValue(row) });

describe('requireSupplierOfCategory (BE-SUP-14)', () => {
  it('returns the supplier when the category matches', async () => {
    const s = { id: 3, code: 'XE-1', serviceCategory: 'TRANSPORT' };
    await expect(requireSupplierOfCategory(repo(s), fakeDb, 3, 'TRANSPORT')).resolves.toBe(s);
  });

  it('404 when the supplier does not exist', async () => {
    await expect(requireSupplierOfCategory(repo(undefined), fakeDb, 9, 'VISA')).rejects.toThrow(
      NotFoundError,
    );
  });

  it('422 with expected/actual category in details', async () => {
    const s = { id: 3, code: 'XE-1', serviceCategory: 'TRANSPORT' };
    await expect(requireSupplierOfCategory(repo(s), fakeDb, 3, 'ACCOMMODATION')).rejects.toMatchObject({
      statusCode: 422,
      code: 'BUSINESS_RULE',
      details: {
        supplierId: 3,
        supplierCode: 'XE-1',
        expectedCategory: 'ACCOMMODATION',
        actualCategory: 'TRANSPORT',
      },
    });
  });
});
