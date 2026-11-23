import { describe, expect, it } from 'vitest';
import { paxTierPriceSnapshot } from './quotation-pax-tier-snapshot.js';

describe('paxTierPriceSnapshot', () => {
  it('keeps only the prices a customer may see', () => {
    const snapshot = paxTierPriceSnapshot({
      currencyCode: 'USD',
      options: [
        { code: 'A', name: '4★ trung tâm' },
        { code: 'B', name: '5★ ven biển' },
      ],
      tiers: [
        {
          min: 10,
          max: 14,
          paying: 10,
          foc: 0,
          cells: [
            { code: 'A', pricePerPerson: 160.72, marginPct: 18.4, totalAmount: 1607.2, belowFloor: false },
            { code: 'B', pricePerPerson: 172.1, marginPct: 9.4, totalAmount: 1721, belowFloor: true },
          ],
          notes: [
            {
              code: 'VEHICLE_RESIZED',
              itemId: 7,
              dayNumber: 2,
              tone: 'info',
              message: 'xe 16 → 29 chỗ',
            },
          ],
        },
      ],
    });

    expect(snapshot).toEqual({
      currency: 'USD',
      options: [
        { code: 'A', name: '4★ trung tâm' },
        { code: 'B', name: '5★ ven biển' },
      ],
      rows: [
        {
          min: 10,
          max: 14,
          foc: 0,
          cells: [
            { code: 'A', price_per_person: 160.72 },
            { code: 'B', price_per_person: 172.1 },
          ],
        },
      ],
    });
    const json = JSON.stringify(snapshot);
    expect(json).not.toContain('margin');
    expect(json).not.toContain('below');
    expect(json).not.toContain('vehicle');
  });

  it('carries the FOC count per tier', () => {
    const snapshot = paxTierPriceSnapshot({
      currencyCode: 'VND',
      options: [{ code: 'A', name: 'Báo giá' }],
      tiers: [
        {
          min: 15,
          max: 19,
          paying: 15,
          foc: 1,
          cells: [{ code: 'A', pricePerPerson: 4500000, marginPct: 12, totalAmount: 67500000, belowFloor: false }],
          notes: [],
        },
      ],
    });
    expect(snapshot.rows[0]).toMatchObject({ foc: 1, cells: [{ code: 'A', price_per_person: 4500000 }] });
  });
});
