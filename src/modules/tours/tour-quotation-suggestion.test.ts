import { describe, expect, it } from 'vitest';
import { suggestServiceQuantity, type VehicleChoiceRow } from './tour-quotation-suggestion.js';

const vehicles = (...seats: number[]): VehicleChoiceRow[] => seats.map((seats) => ({ seats }));

describe('suggestServiceQuantity', () => {
  it('suggests twin rooms as ⌈guests ÷ 2⌉', () => {
    const s = suggestServiceQuantity({ serviceCategory: 'ACCOMMODATION', unit: 'ROOM' }, 21);
    expect(s).toMatchObject({ quantity: 11, vehicle: null });
    expect(s.reason).toContain('21 khách ÷ 2');
  });

  it('does not guess a room count for a non-room unit', () => {
    const s = suggestServiceQuantity({ serviceCategory: 'ACCOMMODATION', unit: 'PAX' }, 21);
    expect(s.quantity).toBeNull();
  });

  it('suggests meals and tickets as the number of guests', () => {
    expect(suggestServiceQuantity({ serviceCategory: 'DINING', unit: 'PAX' }, 21).quantity).toBe(21);
    expect(suggestServiceQuantity({ serviceCategory: 'DINING', unit: 'Suất' }, 21).quantity).toBe(21);
    expect(suggestServiceQuantity({ serviceCategory: 'ATTRACTION', unit: 'PAX' }, 21).quantity).toBe(21);
  });

  it('UC-D09: skips visa — handled at the guest-list step, not in the quotation', () => {
    const s = suggestServiceQuantity({ serviceCategory: 'VISA', unit: 'PAX' }, 21);
    expect(s.quantity).toBeNull();
    expect(s.reason).toMatch(/đoàn khách/);
  });

  it('suggests dining tables as ⌈guests ÷ 10⌉', () => {
    expect(suggestServiceQuantity({ serviceCategory: 'DINING', unit: 'Bàn' }, 21).quantity).toBe(3);
  });

  it('suggests the smallest vehicle that seats guests + 1 guide', () => {
    const s = suggestServiceQuantity(
      { serviceCategory: 'TRANSPORT', unit: 'TRIP' },
      21,
      vehicles(16, 35, 45),
    );
    expect(s).toMatchObject({ quantity: 1, vehicle: { seats: 35, neededSeats: 22 } });
  });

  it('keeps one vehicle and asks the seller when no same-route price fits', () => {
    const s = suggestServiceQuantity({ serviceCategory: 'TRANSPORT', unit: 'TRIP' }, 21, vehicles(16));
    expect(s.quantity).toBe(1);
    expect(s.vehicle).toBeNull();
    expect(s.reason).toContain('tự nhập');
  });

  it('returns null for an unclassified service', () => {
    expect(suggestServiceQuantity({ serviceCategory: null, unit: null }, 21).quantity).toBeNull();
  });
});
