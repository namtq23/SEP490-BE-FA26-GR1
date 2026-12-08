import { describe, expect, it } from 'vitest';
import { buildTourDayDoc } from './tour-day.builder.js';

describe('buildTourDayDoc (BE-AIT-11)', () => {
  const day = (
    dayNumber: number,
    areaId: number,
    items: { serviceCategory: string; roomTypeId?: number }[],
  ) => ({
    dayNumber,
    title: `Ngày ${dayNumber}`,
    description: null,
    areaNames: [`Khu ${areaId}`],
    administrativeAreaIds: [areaId],
    items: items.map((i) => ({
      description: i.serviceCategory,
      meals: [],
      roomTypeId: i.roomTypeId ?? null,
      ...i,
    })),
  });
  const raw = (dayNumber: number, ids: Partial<Record<string, number>>) => ({
    dayNumber,
    items: [
      {
        serviceCategory: 'X',
        roomTypeId: ids.room ?? null,
        menuPackageId: ids.menu ?? null,
        ticketTypeId: ids.ticket ?? null,
        vehicleRouteId: ids.route ?? null,
      },
    ],
  });
  const doc = buildTourDayDoc({
    tour: { id: 5, name: 'Bắc  Bộ', durationDays: 2, description: 'không vào đoạn ngày' },
    days: [
      day(2, 20, [{ serviceCategory: 'DINING' }]),
      day(1, 10, [{ serviceCategory: 'ACCOMMODATION', roomTypeId: 1 }]),
    ],
    raw: [raw(1, { room: 1, route: 7, ticket: 3 }), raw(2, { menu: 4, route: 8 })],
    hotels: [{ roomTypeId: 1, name: 'KS A', starRating: 4, starTierIds: [] }],
    entities: {
      hotelOf: new Map([[1, 100]]),
      restaurantOf: new Map([[4, 400]]),
      attractionOf: new Map([[3, 300]]),
      hoursOf: new Map<number, number | null>([
        [7, 2.5],
        [8, null],
      ]),
    },
  });
  it('makes one section per day in order with day metadata', () => {
    expect(doc.title).toBe('[Ngày mẫu] Bắc Bộ');
    expect(doc.metadata).toEqual({ kind: 'TOUR_DAY', tourId: 5, days: 2 });
    expect(doc.sections.map((s) => s.metadata?.dayNumber)).toEqual([1, 2]);
    expect(doc.sections[0]!.metadata).toEqual({
      dayNumber: 1,
      areaIds: [10],
      overnightAreaId: 10,
      attractionIds: [300],
      restaurantIds: [],
      hotelId: 100,
      driveHours: 2.5,
    });
  });
  it('has no overnight on the last day and unknown drive hours when a route lacks them', () => {
    expect(doc.sections[1]!.metadata).toMatchObject({
      overnightAreaId: null,
      restaurantIds: [400],
      driveHours: null,
    });
  });
  it('keeps the tour description out of day text', () => {
    expect(doc.sections[0]!.text).toContain('Ngày 1');
    expect(doc.sections.some((s) => s.text.includes('không vào đoạn ngày'))).toBe(false);
  });
});
