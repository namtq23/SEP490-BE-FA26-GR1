import { describe, expect, it } from 'vitest';
import { tourQuoteUnitsMatch } from './tour-quotation-unit.js';

describe('matching tour quotation units to a price', () => {
  it('accepts a meal or ticket against a per-person price for its own category', () => {
    expect(tourQuoteUnitsMatch('Suất', 'PERSON', 'DINING')).toBe(true);
    expect(tourQuoteUnitsMatch('Vé', 'PAX', 'ATTRACTION')).toBe(true);
    expect(tourQuoteUnitsMatch('Vé', 'PERSON', 'DINING')).toBe(false);
  });

  it('keeps different bases such as table and guest separate', () => {
    expect(tourQuoteUnitsMatch('Bàn', 'PERSON', 'DINING')).toBe(false);
    expect(tourQuoteUnitsMatch('Xe', 'TRIP', 'TRANSPORT')).toBe(false);
    expect(tourQuoteUnitsMatch('Phòng', 'ROOM', 'ACCOMMODATION')).toBe(true);
  });

  it('prices a transport trip with the route package price, but not a vehicle day', () => {
    expect(tourQuoteUnitsMatch('TRIP', 'PACKAGE', 'TRANSPORT')).toBe(true);
    expect(tourQuoteUnitsMatch('Chuyến', 'Gói', 'TRANSPORT')).toBe(true);
    expect(tourQuoteUnitsMatch('PACKAGE', 'TRIP', 'TRANSPORT')).toBe(true);
    expect(tourQuoteUnitsMatch('VEHICLE_DAY', 'PACKAGE', 'TRANSPORT')).toBe(false);
    expect(tourQuoteUnitsMatch('TRIP', 'PACKAGE', 'ATTRACTION')).toBe(false);
  });
});
