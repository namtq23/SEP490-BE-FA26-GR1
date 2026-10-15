import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { NotFoundError } from '../../shared/errors/index.js';
import type { PricesRepository } from './prices.repository.js';
import { createPricesService } from './prices.service.js';

function setup(overrides: Partial<Record<keyof PricesRepository, unknown>> = {}) {
  const repo = {
    insertContract: vi.fn().mockResolvedValue({ id: 1 }),
    insertServicePrice: vi.fn().mockResolvedValue({ id: 2 }),
    updateServicePrice: vi.fn().mockResolvedValue({ id: 2, isActive: false }),
    ...overrides,
  } as unknown as PricesRepository;
  const tx = fakeTxRunner();
  return { service: createPricesService({ db: fakeDb, runInTx: tx.runInTx, repo }), repo, tx };
}

describe('prices.service', () => {
  it('records the actor as recordedBy on contracts', async () => {
    const { service, repo } = setup();
    await service.createContract(4, {
      supplierId: 3,
      contractNumber: 'HĐ-1',
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
    });
    expect(repo.insertContract).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ recordedBy: 4 }),
    );
  });

  it('records the actor as updatedBy and never writes netPrice', async () => {
    const { service, repo } = setup();
    await service.createServicePrice(4, {
      roomTypeId: 1,
      unitPrice: 100,
      currencyCode: 'USD',
      pricingUnit: 'ROOM',
      validFrom: '2026-12-01',
      validTo: '2026-12-31',
      isActive: true,
    });
    const values = vi.mocked(repo.insertServicePrice).mock.calls[0]![1];
    expect(values).toMatchObject({ updatedBy: 4 });
    expect(values).not.toHaveProperty('netPrice');
  });

  it('hides a price by setting isActive=false', async () => {
    const { service, repo, tx } = setup();
    await service.setServicePriceActive(4, 2, false);
    expect(repo.updateServicePrice).toHaveBeenCalledWith(expect.anything(), 2, {
      isActive: false,
      updatedBy: 4,
    });
    expect(tx.actors).toEqual([4]);
  });

  it('throws NotFound when the price does not exist', async () => {
    const { service } = setup({ updateServicePrice: vi.fn().mockResolvedValue(undefined) });
    await expect(service.setServicePriceActive(4, 99, false)).rejects.toThrow(NotFoundError);
  });
});
