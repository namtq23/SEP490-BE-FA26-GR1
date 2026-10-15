import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { BusinessRuleError } from '../../shared/errors/index.js';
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
