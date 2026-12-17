import { describe, expect, it } from 'vitest';
import { dayInput, transportUnitKey } from './planning-persistence.repository.js';
import type { PlanDay, PlanItem } from './planning.types.js';

const item = (over: Partial<PlanItem>): PlanItem => ({
  kind: 'TRANSPORT',
  name: 'Hà Nội – Hạ Long',
  ref: 'V1',
  meals: [],
  note: '',
  source: 'CUSTOMER',
  vehicleRouteId: 3,
  vehicleTypeId: 2,
  ...over,
});
const day = (items: PlanItem[]): PlanDay => ({
  dayNumber: 2,
  title: 'Quảng Ninh',
  area: { id: 17, name: 'Quảng Ninh' },
  overnightArea: null,
  items,
  description: '',
  why: [],
});

describe('dayInput transport unit', () => {
  it('uses the pricing unit of the route price so the quotation can apply it', () => {
    const units = new Map([[transportUnitKey(3, 2), 'PACKAGE']]);
    expect(dayInput(day([item({})]), units).items[0]!.unit).toBe('PACKAGE');
  });

  it('matches the vehicle type, not only the route', () => {
    const units = new Map([[transportUnitKey(3, 5), 'VEHICLE']]);
    expect(dayInput(day([item({})]), units).items[0]!.unit).toBe('TRIP');
  });

  it('falls back to TRIP when the route has no price yet', () => {
    expect(dayInput(day([item({ vehicleTypeId: null })])).items[0]!.unit).toBe('TRIP');
  });

  it('keeps room and per-person units for other services', () => {
    const units = new Map([[transportUnitKey(3, 2), 'PACKAGE']]);
    const out = dayInput(
      day([
        item({ kind: 'ACCOMMODATION', roomTypeId: 9, vehicleRouteId: undefined }),
        item({ kind: 'ATTRACTION', ticketTypeId: 4, vehicleRouteId: undefined }),
      ]),
      units,
    );
    expect(out.items.map((i) => i.unit)).toEqual(['ROOM', 'PAX']);
  });
});
