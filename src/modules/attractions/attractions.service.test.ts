import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { NotFoundError } from '../../shared/errors/index.js';
import type { AttractionsRepository } from './attractions.repository.js';
import { createAttractionsService } from './attractions.service.js';

vi.mock('../../shared/db/usage.repository.js', () => ({
  countTourGroupServices: vi.fn().mockResolvedValue(0),
}));

const attraction = {
  id: 5,
  supplierId: 3,
  name: 'Bà Nà',
  address: null,
  status: 'ACTIVE',
  ticketTypeCount: 0,
  activePriceCount: 0,
};
const ticket = {
  id: 7,
  attractionId: 5,
  name: 'Vé người lớn',
  visitorCategory: 'ADULT',
  eligibilityConditions: null,
  serviceRef: 'TICKET:7',
  currentPublishedPrice: null,
  attractionName: 'Bà Nà',
  attractionStatus: 'ACTIVE',
  supplierId: 3,
  supplierCode: 'CD-1',
  supplierName: 'NCC CĐ',
};

function setup(
  category = 'ATTRACTION',
  overrides: Partial<Record<keyof AttractionsRepository, unknown>> = {},
) {
  const repo = {
    findAttraction: vi.fn().mockResolvedValue(attraction),
    insertAttraction: vi.fn().mockResolvedValue({ id: 5 }),
    countTickets: vi.fn().mockResolvedValue(0),
    deleteAttraction: vi.fn(),
    findTicket: vi.fn().mockResolvedValue(ticket),
    insertTicket: vi.fn().mockResolvedValue({ id: 7 }),
    ticketUsage: vi.fn().mockResolvedValue({ servicePrices: 0, tourItems: 0 }),
    deleteTicket: vi.fn(),
    ...overrides,
  } as unknown as AttractionsRepository;
  const suppliers = {
    findById: vi.fn().mockResolvedValue({ id: 3, code: 'CD-1', serviceCategory: category }),
  };
  const tx = fakeTxRunner();
  return {
    service: createAttractionsService({ db: fakeDb, runInTx: tx.runInTx, repo, suppliers }),
    repo,
    tx,
  };
}

describe('attractions.service', () => {
  it('creates an attraction for an ATTRACTION supplier', async () => {
    const { service, repo, tx } = setup();
    await service.createAttraction(7, 3, { name: 'Bà Nà' });
    expect(repo.insertAttraction).toHaveBeenCalledWith(expect.anything(), { name: 'Bà Nà', supplierId: 3 });
    expect(tx.actors).toEqual([7]);
  });

  it('422 with expectedCategory=ATTRACTION for a DINING supplier', async () => {
    const { service } = setup('DINING');
    await expect(service.createAttraction(7, 3, { name: 'X' })).rejects.toMatchObject({
      statusCode: 422,
      details: { expectedCategory: 'ATTRACTION' },
    });
  });

  it('409 with ticketTypes when deleting an attraction that still has tickets', async () => {
    const { service, repo } = setup('ATTRACTION', { countTickets: vi.fn().mockResolvedValue(1) });
    await expect(service.deleteAttraction(7, 5)).rejects.toMatchObject({
      statusCode: 409,
      details: { ticketTypes: 1 },
    });
    expect(repo.deleteAttraction).not.toHaveBeenCalled();
  });

  it('ticket detail nests attraction and supplier, flat fields drop join columns', async () => {
    const res = await setup().service.getTicket(7);
    expect(res).toMatchObject({
      serviceRef: 'TICKET:7',
      attraction: { id: 5, name: 'Bà Nà' },
      supplier: { id: 3, code: 'CD-1' },
    });
    expect(res).not.toHaveProperty('attractionName');
  });

  it('404 for an unknown ticket type', async () => {
    const { service } = setup('ATTRACTION', { findTicket: vi.fn().mockResolvedValue(undefined) });
    await expect(service.getTicket(99)).rejects.toThrow(NotFoundError);
  });

  it('409 with servicePrices when deleting a priced ticket (even hidden)', async () => {
    const { service, repo } = setup('ATTRACTION', {
      ticketUsage: vi.fn().mockResolvedValue({ servicePrices: 1, tourItems: 0 }),
    });
    await expect(service.deleteTicket(7, 7)).rejects.toMatchObject({
      statusCode: 409,
      details: { servicePrices: 1 },
    });
    expect(repo.deleteTicket).not.toHaveBeenCalled();
  });
});
