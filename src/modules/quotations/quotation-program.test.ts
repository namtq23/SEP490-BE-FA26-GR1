import { describe, expect, it } from 'vitest';
import { programSourceId, invalidPriceIds } from './quotation-program.js';
describe('group program metadata', () => {
  it('flags context mismatches even while the price dates are valid', () => {
    expect(
      invalidPriceIds('2026-12-20', [
        { id: 1, dayNumber: 1, validFrom: '2026-01-01', validTo: '2026-12-31', priceMatchesContext: false },
        { id: 2, dayNumber: 1, validFrom: null, validTo: null, priceMatchesContext: true },
      ]),
    ).toEqual([1]);
  });
  it('recognizes explicit template provenance and does not guess old codes', () => {
    expect(programSourceId('QG-42-abc')).toBe(42);
    expect(programSourceId('QUO-V-abc')).toBeNull();
  });
  it('checks each service date across month/year boundaries and includes both validity endpoints', () => {
    const rows = [1, 2, 3].map((id) => ({
      id,
      dayNumber: id,
      validFrom: '2026-12-31',
      validTo: '2027-01-01',
    }));
    expect(invalidPriceIds('2026-12-31', rows)).toEqual([3]);
  });
});
