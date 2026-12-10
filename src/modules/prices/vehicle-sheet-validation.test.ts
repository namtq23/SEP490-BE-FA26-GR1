import { describe, expect, it } from 'vitest';
import { assertVehicleTypes, fillVehicleTypes } from './vehicle-sheet-validation.js';

const cell = (vehicleRouteId: number, vehicleTypeId: number | null, price: number | null = 100) => ({
  vehicleRouteId,
  vehicleTypeId,
  commonPrice: price,
  offerPrice: null,
});
const repo = (cells: ReturnType<typeof cell>[]) => ({ listCells: async () => cells as never });

describe('fillVehicleTypes', () => {
  it('copies the route’s vehicle type to cells typed in the matrix without one', async () => {
    const out = await fillVehicleTypes(
      {} as never,
      { id: 1 },
      [{ serviceItemId: 94, commonPrice: 1 }],
      repo([cell(94, 5)]),
    );
    expect(out[0]!.vehicleTypeId).toBe(5);
  });
  it('uses the type chosen in the same save, and leaves unknown routes empty', async () => {
    const out = await fillVehicleTypes(
      {} as never,
      { id: 1 },
      [
        { serviceItemId: 110, vehicleTypeId: 7, marketSegmentId: 25 },
        { serviceItemId: 110, commonPrice: 1, marketSegmentId: 26 },
        { serviceItemId: 111, commonPrice: 1 },
      ],
      repo([cell(110, 5)]),
    );
    expect(out.map((p) => p.vehicleTypeId)).toEqual([7, 7, undefined]);
  });
});

describe('assertVehicleTypes', () => {
  it('blocks approval while a priced route has no vehicle type, naming the route', () => {
    expect(() => assertVehicleTypes([cell(110, null), cell(94, 5)], (id) => `Tuyến ${id}`)).toThrow(
      'Chưa chọn loại xe cho tuyến: Tuyến 110',
    );
  });
  it('ignores empty cells', () => {
    expect(() => assertVehicleTypes([cell(110, null, null)], String)).not.toThrow();
  });
});
