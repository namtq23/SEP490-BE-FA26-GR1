import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { NotFoundError } from '../../shared/errors/index.js';
import type { VisaRepository } from './visa.repository.js';
import { createVisaService } from './visa.service.js';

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

vi.mock('../../shared/db/usage.repository.js', () => ({
  countTourGroupServices: vi.fn().mockResolvedValue(0),
}));

const service = {
  id: 1,
  supplierId: 3,
  visaTypeId: 2,
  visaTypeCode: 'E-VISA',
  visaTypeName: 'E-visa',
  name: 'E-visa 30 ngày',
  country: 'VN',
  countryId: 1,
  countryName: 'Việt Nam',
  airportCode: 'SGN',
  serviceTier: 'FAST_TRACK',
  processNotes: null,
  serviceLevel: null,
  serviceLocation: null,
  processingDays: 3,
};

function setup(category = 'VISA', overrides: Partial<Record<keyof VisaRepository, unknown>> = {}) {
  const repo = {
    find: vi.fn().mockResolvedValue(service),
    visaTypeExists: vi.fn().mockResolvedValue(true),
    insert: vi.fn().mockResolvedValue({ id: 1 }),
    update: vi.fn(),
    findSupplier: vi.fn().mockResolvedValue({ id: 3, code: 'VS-1', name: 'NCC Visa', status: 'ACTIVE' }),
    activePriceCount: vi.fn().mockResolvedValue(1),
    recordCountsByStatus: vi.fn().mockResolvedValue([
      { status: 'DRAFT', n: '2' },
      { status: 'APPROVED', n: '1' },
    ]),
    usage: vi.fn().mockResolvedValue({ servicePriceCount: 0, tourItemCount: 0, visaRecordCount: 0 }),
    delete: vi.fn(),
    ...overrides,
  } as unknown as VisaRepository;
  const suppliers = {
    findById: vi.fn().mockResolvedValue({ id: 3, code: 'VS-1', serviceCategory: category }),
  };
  const tx = fakeTxRunner();
  return { service: createVisaService({ db: fakeDb, runInTx: tx.runInTx, repo, suppliers }), repo, tx };
}

describe('visa.service', () => {
  it('creates a visa service for a VISA supplier with an existing visa type', async () => {
    const { service: s, repo, tx } = setup();
    await expect(s.createService(7, 3, { visaTypeId: 2, name: 'E-visa' })).resolves.toMatchObject({
      visaTypeCode: 'E-VISA',
    });
    expect(repo.insert).toHaveBeenCalledWith(expect.anything(), {
      visaTypeId: 2,
      name: 'E-visa',
      supplierId: 3,
    });
    expect(tx.actors).toEqual([7]);
  });

  it('422 for an unknown country', async () => {
    const { service: s, repo } = setup('VISA', { countryExists: vi.fn().mockResolvedValue(false) });
    await expect(s.createService(7, 3, { visaTypeId: 2, name: 'X', countryId: 99 })).rejects.toMatchObject({
      statusCode: 422,
      details: { countryId: 99 },
    });
    expect(repo.insert).not.toHaveBeenCalled();
  });

  it('422 for an unknown visa type (not a 409 FK error)', async () => {
    const { service: s, repo } = setup('VISA', { visaTypeExists: vi.fn().mockResolvedValue(false) });
    await expect(s.createService(7, 3, { visaTypeId: 99, name: 'X' })).rejects.toMatchObject({
      statusCode: 422,
      details: { visaTypeId: 99 },
    });
    expect(repo.insert).not.toHaveBeenCalled();
  });

  it('422 with expectedCategory=VISA for a TRANSPORT supplier', async () => {
    const { service: s } = setup('TRANSPORT');
    await expect(s.createService(7, 3, { visaTypeId: 2, name: 'X' })).rejects.toMatchObject({
      statusCode: 422,
      details: { expectedCategory: 'VISA' },
    });
  });

  it('detail has all five record status counts', async () => {
    const res = await setup().service.getService(1);
    expect(res.recordCounts).toEqual({ DRAFT: 2, SUBMITTED: 0, APPROVED: 1, REJECTED: 0, CANCELLED: 0 });
    expect(res.activePriceCount).toBe(1);
  });

  it('404 for an unknown visa service', async () => {
    const { service: s } = setup('VISA', { find: vi.fn().mockResolvedValue(undefined) });
    await expect(s.getService(9)).rejects.toThrow(NotFoundError);
  });

  it('409 with visaRecordCount when a record uses the service', async () => {
    const { service: s, repo } = setup('VISA', {
      usage: vi.fn().mockResolvedValue({ servicePriceCount: 0, tourItemCount: 0, visaRecordCount: 1 }),
    });
    await expect(s.deleteService(7, 1)).rejects.toMatchObject({
      statusCode: 409,
      details: { visaRecordCount: 1 },
    });
    expect(repo.delete).not.toHaveBeenCalled();
  });
});
