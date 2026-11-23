import { describe, expect, it } from 'vitest';
import { buildScales } from './supplier-scale.js';

const none = { hotels: [], seats: [], meals: [], tickets: [], visas: [] };

describe('buildScales', () => {
  it('gives every supplier an entry, empty when it has no services', () => {
    expect(buildScales([1], none).get(1)).toEqual({
      starRating: null,
      starTierName: null,
      seatCapacities: [],
      mealPrice: null,
      ticketTypes: [],
      visaTypes: [],
    });
  });

  it('groups each kind of fact by supplier', () => {
    const scales = buildScales([1, 2, 3, 4, 5], {
      hotels: [
        { supplierId: 1, starRating: 5, starTierName: '5★ quốc tế' },
        { supplierId: 1, starRating: 3, starTierName: '3★ tiêu chuẩn' },
      ],
      seats: [
        { supplierId: 2, seatCapacity: 16 },
        { supplierId: 2, seatCapacity: 45 },
      ],
      meals: [
        { supplierId: 3, currencyCode: 'USD', minPrice: 8, maxPrice: 25, priceCount: 6 },
        { supplierId: 3, currencyCode: 'VND', minPrice: 150000, maxPrice: 150000, priceCount: 1 },
      ],
      tickets: [{ supplierId: 4, name: 'Người lớn' }],
      visas: [{ supplierId: 5, name: 'Visa đoàn' }],
    });
    expect(scales.get(1)).toMatchObject({ starRating: 5, starTierName: '5★ quốc tế' });
    expect(scales.get(2)?.seatCapacities).toEqual([16, 45]);
    expect(scales.get(3)?.mealPrice).toEqual({ min: 8, max: 25, currencyCode: 'USD' });
    expect(scales.get(4)?.ticketTypes).toEqual(['Người lớn']);
    expect(scales.get(5)?.visaTypes).toEqual(['Visa đoàn']);
  });
});
