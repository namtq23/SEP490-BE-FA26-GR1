import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../shared/errors/index.js';

vi.mock('./prices.repository.js', () => ({
  pricesRepository: {
    findServicePrice: vi.fn(),
    updateServicePrice: vi.fn(),
    insertServicePrice: vi.fn(),
  },
}));
vi.mock('./visa-prices.repository.js', () => ({
  visaPricesRepository: {
    lockSupplier: vi.fn(),
    supplier: vi.fn(),
    visaService: vi.fn(),
    list: vi.fn(),
  },
}));

import { createVisaPricesService } from './visa-prices.service.js';
import { pricesRepository } from './prices.repository.js';
import { visaPricesRepository as repo } from './visa-prices.repository.js';

function setup() {
  const tx = fakeTxRunner();
  const service = createVisaPricesService(fakeDb, tx.runInTx);
  return { service, tx };
}

const yearInput = (over: Partial<Record<string, unknown>> = {}) => ({
  supplierId: 1,
  visaServiceId: 10,
  unitPrice: 50,
  pricingUnit: 'PERSON' as 'PERSON' | 'GROUP',
  seasonId: null,
  previousPriceId: undefined,
  validFrom: '2027-01-01',
  validTo: '2027-12-31',
  conditions: null,
  ...over,
});

describe('visa prices service: list', () => {
  beforeEach(() => vi.clearAllMocks());
  it('throws NotFoundError when the supplier does not exist', async () => {
    (repo.supplier as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    const { service } = setup();
    await expect(service.list(1)).rejects.toThrow(NotFoundError);
  });
  it('rejects a non-visa supplier', async () => {
    (repo.supplier as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1, serviceCategory: 'DINING' });
    const { service } = setup();
    await expect(service.list(1)).rejects.toThrow(BusinessRuleError);
  });
  it('lists prices for a valid visa supplier', async () => {
    (repo.supplier as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1, serviceCategory: 'VISA' });
    (repo.list as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: 5 }]);
    const { service } = setup();
    await expect(service.list(1)).resolves.toEqual([{ id: 5 }]);
  });
});

describe('visa prices service: save', () => {
  beforeEach(() => vi.clearAllMocks());

  it('throws NotFoundError when locking a supplier that does not exist', async () => {
    (repo.lockSupplier as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    const { service } = setup();
    await expect(service.save(1, yearInput())).rejects.toThrow(NotFoundError);
  });
  it('rejects a non-visa supplier', async () => {
    (repo.lockSupplier as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1, serviceCategory: 'ATTRACTION', status: 'ACTIVE' });
    const { service } = setup();
    await expect(service.save(1, yearInput())).rejects.toThrow(BusinessRuleError);
  });
  it('rejects an inactive supplier', async () => {
    (repo.lockSupplier as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1, serviceCategory: 'VISA', status: 'INACTIVE' });
    const { service } = setup();
    await expect(service.save(1, yearInput())).rejects.toThrow(BusinessRuleError);
  });
  it('rejects a visa service that does not belong to the supplier', async () => {
    (repo.lockSupplier as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1, serviceCategory: 'VISA', status: 'ACTIVE' });
    (repo.visaService as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 10, supplierId: 2 });
    const { service } = setup();
    await expect(service.save(1, yearInput())).rejects.toThrow(BusinessRuleError);
  });
  it('rejects a non-full-year validity range without a season', async () => {
    (repo.lockSupplier as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1, serviceCategory: 'VISA', status: 'ACTIVE' });
    (repo.visaService as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 10, supplierId: 1 });
    const { service } = setup();
    await expect(
      service.save(1, yearInput({ validFrom: '2027-02-01', validTo: '2027-12-31' })),
    ).rejects.toThrow(BusinessRuleError);
  });
  it('saves a new full-year price when no previous price is replaced', async () => {
    (repo.lockSupplier as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1, serviceCategory: 'VISA', status: 'ACTIVE' });
    (repo.visaService as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 10, supplierId: 1 });
    (pricesRepository.insertServicePrice as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 99 });
    const { service, tx } = setup();
    const result = await service.save(7, yearInput());
    expect(result).toEqual({ id: 99 });
    expect(tx.actors).toEqual([7]);
    expect(pricesRepository.insertServicePrice).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ visaServiceId: 10, currencyCode: 'USD', isActive: true, updatedBy: 7 }),
    );
    expect(pricesRepository.updateServicePrice).not.toHaveBeenCalled();
  });
  it('rejects replacing a price for a different visa service', async () => {
    (repo.lockSupplier as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1, serviceCategory: 'VISA', status: 'ACTIVE' });
    (repo.visaService as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 10, supplierId: 1 });
    (pricesRepository.findServicePrice as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 50,
      visaServiceId: 11,
      marketSegmentId: null,
      contractAddendumId: null,
      isActive: true,
      currencyCode: 'USD',
    });
    const { service } = setup();
    await expect(service.save(1, yearInput({ previousPriceId: 50 }))).rejects.toThrow(BusinessRuleError);
  });
  it('rejects replacing an inactive price with ConflictError', async () => {
    (repo.lockSupplier as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1, serviceCategory: 'VISA', status: 'ACTIVE' });
    (repo.visaService as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 10, supplierId: 1 });
    (pricesRepository.findServicePrice as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 50,
      visaServiceId: 10,
      marketSegmentId: null,
      contractAddendumId: null,
      isActive: false,
      currencyCode: 'USD',
    });
    const { service } = setup();
    await expect(service.save(1, yearInput({ previousPriceId: 50 }))).rejects.toThrow(ConflictError);
  });
  it('rejects replacing a price not quoted in USD', async () => {
    (repo.lockSupplier as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1, serviceCategory: 'VISA', status: 'ACTIVE' });
    (repo.visaService as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 10, supplierId: 1 });
    (pricesRepository.findServicePrice as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 50,
      visaServiceId: 10,
      marketSegmentId: null,
      contractAddendumId: null,
      isActive: true,
      currencyCode: 'VND',
    });
    const { service } = setup();
    await expect(service.save(1, yearInput({ previousPriceId: 50 }))).rejects.toThrow(BusinessRuleError);
  });
  it('deactivates the previous price and inserts a replacement', async () => {
    (repo.lockSupplier as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1, serviceCategory: 'VISA', status: 'ACTIVE' });
    (repo.visaService as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 10, supplierId: 1 });
    (pricesRepository.findServicePrice as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 50,
      visaServiceId: 10,
      marketSegmentId: null,
      contractAddendumId: null,
      isActive: true,
      currencyCode: 'USD',
      priceContractId: null,
      seasonId: null,
    });
    (pricesRepository.insertServicePrice as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 99 });
    const { service } = setup();
    await service.save(7, yearInput({ previousPriceId: 50 }));
    expect(pricesRepository.updateServicePrice).toHaveBeenCalledWith(expect.anything(), 50, {
      isActive: false,
      updatedBy: 7,
    });
    expect(pricesRepository.insertServicePrice).toHaveBeenCalled();
  });
});

describe('visa prices service: saveMany', () => {
  beforeEach(() => vi.clearAllMocks());
  it('saves every row atomically when all are valid', async () => {
    (repo.lockSupplier as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1, serviceCategory: 'VISA', status: 'ACTIVE' });
    (repo.visaService as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 10, supplierId: 1 });
    (pricesRepository.insertServicePrice as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ id: 1 })
      .mockResolvedValueOnce({ id: 2 });
    const { service } = setup();
    const result = await service.saveMany(1, {
      supplierId: 1,
      items: [
        { visaServiceId: 10, unitPrice: 1, pricingUnit: 'PERSON', validFrom: '2027-01-01', validTo: '2027-12-31' },
        { visaServiceId: 10, unitPrice: 2, pricingUnit: 'PERSON', validFrom: '2028-01-01', validTo: '2028-12-31' },
      ],
    } as never);
    expect(result).toEqual([{ id: 1 }, { id: 2 }]);
  });
  it('prefixes the error with the failing row number and aborts the batch', async () => {
    (repo.lockSupplier as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1, serviceCategory: 'VISA', status: 'ACTIVE' });
    (repo.visaService as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ id: 10, supplierId: 1 })
      .mockResolvedValueOnce({ id: 11, supplierId: 2 });
    (pricesRepository.insertServicePrice as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ id: 1 });
    const { service } = setup();
    await expect(
      service.saveMany(1, {
        supplierId: 1,
        items: [
          {
            visaServiceId: 10,
            unitPrice: 1,
            pricingUnit: 'PERSON',
            validFrom: '2027-01-01',
            validTo: '2027-12-31',
          },
          {
            visaServiceId: 11,
            unitPrice: 2,
            pricingUnit: 'PERSON',
            validFrom: '2028-01-01',
            validTo: '2028-12-31',
          },
        ],
      } as never),
    ).rejects.toThrow(/^Dòng 2: /);
    expect(pricesRepository.insertServicePrice).toHaveBeenCalledTimes(1);
  });
});
