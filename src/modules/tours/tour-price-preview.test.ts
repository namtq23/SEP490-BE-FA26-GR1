import { describe, expect, it } from 'vitest';
import { classifyPreview } from './tour-price-preview.js';

const row = {
  id: 5,
  netPrice: '42.50',
  currencyCode: 'USD',
  pricingUnit: 'ROOM',
  supplierName: 'Mường Thanh',
};

describe('classifyPreview', () => {
  it('prices exactly one complete candidate', () => {
    expect(classifyPreview(true, [row])).toEqual({
      status: 'PRICED',
      price: { id: 5, netPrice: 42.5, currencyCode: 'USD', pricingUnit: 'ROOM', supplierName: 'Mường Thanh' },
    });
  });
  it('separates unlinked, missing, ambiguous and incomplete prices', () => {
    expect(classifyPreview(false, []).status).toBe('NO_LINK');
    expect(classifyPreview(true, []).status).toBe('NO_PRICE');
    expect(classifyPreview(true, [row, { ...row, id: 6 }]).status).toBe('MULTIPLE');
    expect(classifyPreview(true, [{ ...row, netPrice: null }]).status).toBe('INCOMPLETE');
  });
});
