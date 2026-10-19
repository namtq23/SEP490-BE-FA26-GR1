import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { NotFoundError } from '../../shared/errors/index.js';
import type { TransportRepository } from './transport.repository.js';
import { createTransportService } from './transport.service.js';

const route = {
  id: 5,
  supplierId: 3,
  name: 'Đà Nẵng – Hội An',
  origin: 'Đà Nẵng',
  destination: 'Hội An',
  distanceKm: 30,
  standardHours: 1,
};

function setup(
  serviceCategory = 'TRANSPORT',
  overrides: Partial<Record<keyof TransportRepository, unknown>> = {},
) {
  const repo = {
    find: vi.fn().mockResolvedValue(route),
    insert: vi.fn().mockResolvedValue(route),
    update: vi.fn().mockResolvedValue(route),
    delete: vi.fn(),
    listBySupplier: vi.fn().mockResolvedValue([route]),
    findSupplierOf: vi.fn().mockResolvedValue({ id: 3, code: 'XE-1', name: 'Xe A', status: 'ACTIVE' }),
    pricedVehicleTypes: vi
      .fn()
      .mockResolvedValue([{ id: 2, name: '16 chỗ', seatCapacity: 16, activePriceCount: '2' }]),
    usage: vi.fn().mockResolvedValue({ servicePriceCount: 0, tourItemCount: 0, tourGroupServiceCount: 0 }),
    ...overrides,
  } as unknown as TransportRepository;
  const suppliers = { findById: vi.fn().mockResolvedValue({ id: 3, code: 'XE-1', serviceCategory }) };
  const tx = fakeTxRunner();
  return {
    service: createTransportService({ db: fakeDb, runInTx: tx.runInTx, repo, suppliers }),
    repo,
    tx,
  };
}

describe('transport.service', () => {
  it('creates a route for a TRANSPORT supplier in an audited transaction', async () => {
    const { service, repo, tx } = setup();
    await service.createRoute(9, 3, { name: 'A', origin: 'A', destination: 'A' });
    expect(repo.insert).toHaveBeenCalledWith(expect.anything(), {
      name: 'A',
      origin: 'A',
      destination: 'A',
      supplierId: 3,
    });
    expect(tx.actors).toEqual([9]);
  });

  it('422 with expectedCategory=TRANSPORT for a VISA supplier', async () => {
    const { service, repo } = setup('VISA');
    await expect(
      service.createRoute(9, 3, { name: 'A', origin: 'A', destination: 'B' }),
    ).rejects.toMatchObject({
      statusCode: 422,
      details: { expectedCategory: 'TRANSPORT', actualCategory: 'VISA' },
    });
    expect(repo.insert).not.toHaveBeenCalled();
  });

  it('detail nests supplier, priced vehicle types (numbers) and usage', async () => {
    const res = await setup().service.getRoute(5);
    expect(res).toMatchObject({
      id: 5,
      supplier: { code: 'XE-1' },
      pricedVehicleTypes: [{ id: 2, seatCapacity: 16, activePriceCount: 2 }],
      usage: { servicePriceCount: 0 },
    });
  });

  it('404 for an unknown route', async () => {
    const { service } = setup('TRANSPORT', { find: vi.fn().mockResolvedValue(undefined) });
    await expect(service.getRoute(99)).rejects.toThrow(NotFoundError);
  });

  it('deletes an unused route', async () => {
    const { service, repo } = setup();
    await service.deleteRoute(9, 5);
    expect(repo.delete).toHaveBeenCalledWith(expect.anything(), 5);
  });

  it('409 with servicePriceCount when prices use the route', async () => {
    const { service, repo } = setup('TRANSPORT', {
      usage: vi.fn().mockResolvedValue({ servicePriceCount: 2, tourItemCount: 0, tourGroupServiceCount: 0 }),
    });
    await expect(service.deleteRoute(9, 5)).rejects.toMatchObject({
      statusCode: 409,
      details: { servicePriceCount: 2 },
    });
    expect(repo.delete).not.toHaveBeenCalled();
  });
});
