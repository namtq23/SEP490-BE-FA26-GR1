import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { NotFoundError } from '../../shared/errors/index.js';
import type { PricesRepository } from './prices.repository.js';
import { createPricesService } from './prices.service.js';

vi.mock('../ai/sources/supplier-doc-jobs.js', () => ({
  supplierDocJobs: {
    contract: vi.fn(async () => {}),
    addendum: vi.fn(async () => {}),
    priceSheet: vi.fn(async () => {}),
    servicePrices: vi.fn(async () => {}),
    beforeDeactivate: vi.fn(async () => {}),
    survey: vi.fn(async () => {}),
    feedback: vi.fn(async () => {}),
    visa: vi.fn(async () => {}),
    visaCountry: vi.fn(async () => {}),
  },
}));

function setup(overrides: Partial<Record<keyof PricesRepository, unknown>> = {}) {
  const repo = {
    insertServicePrice: vi.fn().mockResolvedValue({ id: 2 }),
    updateServicePrice: vi.fn().mockResolvedValue({ id: 2, isActive: false }),
    ...overrides,
  } as unknown as PricesRepository;
  const tx = fakeTxRunner();
  return { service: createPricesService({ db: fakeDb, runInTx: tx.runInTx, repo }), repo, tx };
}

describe('prices.service', () => {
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
