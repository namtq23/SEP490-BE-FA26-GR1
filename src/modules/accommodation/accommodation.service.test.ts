import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
import type { AccommodationRepository } from './accommodation.repository.js';
import { createAccommodationService } from './accommodation.service.js';

function setup(serviceCategory: string) {
  const repo = { insertHotel: vi.fn().mockResolvedValue({ id: 1 }) } as unknown as AccommodationRepository;
  const suppliers = { findById: vi.fn().mockResolvedValue({ id: 3, code: 'NCC-1', serviceCategory }) };
  const service = createAccommodationService({
    db: fakeDb,
    runInTx: fakeTxRunner().runInTx,
    repo,
    suppliers,
  });
  return { service, repo };
}

describe('accommodation.service', () => {
  it('creates a hotel for an ACCOMMODATION supplier', async () => {
    const { service, repo } = setup('ACCOMMODATION');
    await service.createHotel(1, 3, { name: 'KS A' });
    expect(repo.insertHotel).toHaveBeenCalledWith(expect.anything(), { name: 'KS A', supplierId: 3 });
  });

  it('rejects hotels for suppliers of another service category', async () => {
    const { service, repo } = setup('TRANSPORT');
    await expect(service.createHotel(1, 3, { name: 'KS A' })).rejects.toThrow(BusinessRuleError);
    expect(repo.insertHotel).not.toHaveBeenCalled();
  });
});

const roomRow = {
  id: 7,
  hotelId: 2,
  name: 'Deluxe',
  maxOccupancy: 2,
  bedType: null,
  isRoh: false,
  hotelName: 'KS A',
  hotelStarRating: 4,
  supplierId: 3,
  supplierCode: 'NCC-1',
  supplierName: 'NCC A',
  supplierStatus: 'ACTIVE',
};

function setupRepo(overrides: Partial<Record<keyof AccommodationRepository, unknown>>) {
  const repo = {
    findHotel: vi.fn().mockResolvedValue({ id: 2 }),
    findRoomTypeDetail: vi.fn().mockResolvedValue(roomRow),
    deleteHotel: vi.fn().mockResolvedValue(true),
    deleteRoomType: vi.fn().mockResolvedValue(true),
    ...overrides,
  } as unknown as AccommodationRepository;
  const tx = fakeTxRunner();
  const service = createAccommodationService({
    db: fakeDb,
    runInTx: tx.runInTx,
    repo,
    suppliers: { findById: vi.fn() },
  });
  return { service, repo, tx };
}

describe('room type detail (BE-ACC-09)', () => {
  it('nests hotel and supplier', async () => {
    const res = await setupRepo({}).service.getRoomType(7);
    expect(res).toMatchObject({
      id: 7,
      hotel: { id: 2, name: 'KS A', starRating: 4 },
      supplier: { id: 3, code: 'NCC-1', status: 'ACTIVE' },
    });
  });

  it('404 for an unknown id', async () => {
    const { service } = setupRepo({ findRoomTypeDetail: vi.fn().mockResolvedValue(undefined) });
    await expect(service.getRoomType(9)).rejects.toThrow(NotFoundError);
  });
});

describe('delete hotel (BE-ACC-10)', () => {
  it('deletes a hotel without room types in an audited transaction', async () => {
    const { service, repo, tx } = setupRepo({ countRoomTypes: vi.fn().mockResolvedValue(0) });
    await service.deleteHotel(9, 2);
    expect(repo.deleteHotel).toHaveBeenCalledWith(expect.anything(), 2);
    expect(tx.actors).toEqual([9]);
  });

  it('409 with roomTypeCount when room types remain', async () => {
    const { service, repo } = setupRepo({ countRoomTypes: vi.fn().mockResolvedValue(2) });
    await expect(service.deleteHotel(9, 2)).rejects.toMatchObject({
      statusCode: 409,
      details: { roomTypeCount: 2 },
    });
    expect(repo.deleteHotel).not.toHaveBeenCalled();
  });
});

describe('delete room type (BE-ACC-11)', () => {
  const usage = (servicePriceCount: number, tourGroupServiceCount = 0) =>
    vi.fn().mockResolvedValue({ servicePriceCount, tourItemCount: 0, tourGroupServiceCount });

  it('deletes an unused room type', async () => {
    const { service, repo } = setupRepo({ countRoomTypeUsage: usage(0) });
    await service.deleteRoomType(9, 7);
    expect(repo.deleteRoomType).toHaveBeenCalledWith(expect.anything(), 7);
  });

  it('409 with servicePriceCount when a price uses it', async () => {
    const { service, repo } = setupRepo({ countRoomTypeUsage: usage(1) });
    await expect(service.deleteRoomType(9, 7)).rejects.toMatchObject({
      statusCode: 409,
      details: { servicePriceCount: 1 },
    });
    expect(repo.deleteRoomType).not.toHaveBeenCalled();
  });

  it('409 when a tour group service (DB 57 bảng) uses it', async () => {
    const { service } = setupRepo({ countRoomTypeUsage: usage(0, 1) });
    await expect(service.deleteRoomType(9, 7)).rejects.toMatchObject({
      details: { tourGroupServiceCount: 1 },
    });
  });
});
