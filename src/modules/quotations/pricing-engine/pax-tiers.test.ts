import { describe, expect, it } from 'vitest';
import { hotelItem, input, rule } from '../../../../test/helpers/pricing-engine.js';
import { computePaxTiers, tierInput, type VehicleOptions } from './pax-tiers.js';

// Đoàn hiện tại 20 + 1 FOC (fixture). Xe 45 chỗ, 200 USD/chuyến; ăn trưa theo tổng người.
const bus = hotelItem({
  id: 9101,
  serviceCategory: 'TRANSPORT',
  starTierIds: [],
  quantity: 1,
  saleQuantity: 1,
  costQuantity: 1,
  occurrenceCount: 1,
  baseCostUnitPrice: 200,
});
const lunch = hotelItem({
  id: 9102,
  serviceCategory: 'DINING',
  starTierIds: [],
  quantity: 21,
  saleQuantity: 21,
  costQuantity: 21,
  occurrenceCount: 1,
  baseCostUnitPrice: 10,
});
const vehicles = (current: number, seats: number[]): Map<number, VehicleOptions> =>
  new Map([
    [
      bus.id,
      {
        currentSeats: current,
        choices: seats.map((s, i) => ({ priceId: i + 1, seats: s, baseCost: s * 5, focPolicy: null })),
      },
    ],
  ]);

describe('tierInput', () => {
  it('re-derives FOC, rooms and per-person quantities at the lowest pax of the tier', () => {
    const base = input({}, [hotelItem(), bus, lunch]);
    const t10 = tierInput(base, 10, new Map());
    expect(t10.input.quotation).toMatchObject({ payingGuestCount: 10, focGuestCount: 0 });
    expect(t10.input.items.map((i) => i.quantity)).toEqual([5, 1, 10]);
    const t30 = tierInput(base, 30, new Map());
    // 30 + 2 FOC = 32 người → 16 phòng, 32 suất.
    expect(t30.input.quotation.focGuestCount).toBe(2);
    expect(t30.input.items.map((i) => i.quantity)).toEqual([16, 1, 32]);
    expect(t30.input.items[0]?.focMode).toBe('AUTO');
  });

  it('resizes the bus to the smallest priced seat count fitting group + guide', () => {
    const t = tierInput(input({}, [bus]), 10, vehicles(45, [16, 29, 45]));
    expect(t.input.items[0]).toMatchObject({ baseCostUnitPrice: 80, salePriceMode: 'AUTO' });
    expect(t.notes).toEqual([
      expect.objectContaining({ code: 'VEHICLE_RESIZED', message: 'xe 45 → 16 chỗ' }),
    ]);
  });

  it('warns when no priced vehicle fits, and notes a missing smaller vehicle', () => {
    const over = tierInput(input({}, [bus]), 20, vehicles(16, [16]));
    expect(over.notes).toEqual([expect.objectContaining({ code: 'VEHICLE_OVER_CAPACITY', tone: 'warning' })]);
    const big = tierInput(input({}, [bus]), 10, vehicles(45, [45]));
    expect(big.notes).toEqual([
      expect.objectContaining({
        code: 'VEHICLE_NO_SMALLER',
        message: 'chưa có giá xe 16 chỗ cùng tuyến — giữ xe 45 chỗ',
      }),
    ]);
  });
});

describe('computePaxTiers', () => {
  it('prices each tier with group-size rules and flags tiers below the margin floor', () => {
    const groupDiscount = rule({
      kind: 'DISCOUNT',
      value: { mode: 'PERCENT', amount: -10 },
      conditions: [{ attribute: 'group_size', operator: 'gte', value: 20 }],
    });
    const base = input({ rules: [groupDiscount], marginFloorPct: 10.5 }, [hotelItem()]);
    const rows = computePaxTiers(base, {
      tiers: [
        { min: 10, max: 14 },
        { min: 20, max: 24 },
      ],
      options: [{ code: 'A', itemIds: null }],
      applied: new Set([9001]),
      vehicles: new Map(),
    });
    // Bậc 10: 5 phòng × 2 đêm × 140 × 1,12 = 1568 → 156,80/khách; chưa đủ 20 người, không giảm.
    expect(rows[0]).toMatchObject({
      paying: 10,
      foc: 0,
      cells: [{ pricePerPerson: 156.8, belowFloor: false }],
    });
    // Bậc 20 (+1 FOC = 21 người ≥ 20): 11 phòng, giảm 10% → 126 × 1,12 × 22 / 20 = 155,23.
    expect(rows[1]).toMatchObject({ paying: 20, foc: 1, cells: [{ pricePerPerson: 155.23 }] });
    expect(rows.every((r) => r.cells[0]!.marginPct === 10.71)).toBe(true);
    expect(rows[0]!.cells[0]!.belowFloor).toBe(false);
  });

  it('gives one column per option using its own lines', () => {
    const rows = computePaxTiers(input({}, [hotelItem(), lunch]), {
      tiers: [{ min: 10, max: 14 }],
      options: [
        { code: 'A', itemIds: [9001] },
        { code: 'B', itemIds: [9001, 9102] },
      ],
      applied: new Set([9001, 9102]),
      vehicles: new Map(),
    });
    const [a, b] = rows[0]!.cells;
    expect(b!.pricePerPerson - a!.pricePerPerson).toBeCloseTo(11.2, 6); // 10 suất × 10 × 1,12 / 10
  });
});
