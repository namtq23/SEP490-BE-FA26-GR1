import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { createQuotationDraftsService } from './quotation-drafts.service.js';
import type { QuotationDraftsRepository } from './quotation-drafts.repository.js';
import { DraftBodySchema } from './quotation-drafts.schemas.js';

function setup(visible = true) {
  const repo = {
    find: vi
      .fn()
      .mockResolvedValue({ tourId: 1, payload: { paying: 20 }, updatedAt: '2026-11-15T12:00:00Z' }),
    list: vi.fn().mockResolvedValue([]),
    upsert: vi.fn(),
    remove: vi.fn(),
  } satisfies Record<keyof QuotationDraftsRepository, unknown>;
  const tours = { find: vi.fn().mockResolvedValue(visible ? { id: 1 } : undefined) };
  const tx = fakeTxRunner();
  const service = createQuotationDraftsService({ db: fakeDb, runInTx: tx.runInTx, tours, repo });
  return { repo, tours, tx, service };
}

describe('quotation form drafts', () => {
  it('saves the draft for the caller inside an actor transaction', async () => {
    const { service, repo, tours, tx } = setup();
    await service.save(2, 1, { payload: { paying: 20 } });
    expect(tx.actors).toEqual([2]);
    expect(tours.find).toHaveBeenCalledWith(expect.anything(), 1, 2);
    expect(repo.upsert).toHaveBeenCalledWith(expect.anything(), 2, 1, { paying: 20 });
  });
  it('refuses drafts for tours the caller cannot see', async () => {
    const { service, repo } = setup(false);
    await expect(service.save(2, 1, { payload: {} })).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.get(2, 1)).rejects.toMatchObject({ statusCode: 404 });
    expect(repo.upsert).not.toHaveBeenCalled();
  });
  it('returns null when there is no draft yet', async () => {
    const { service, repo } = setup();
    repo.find.mockResolvedValueOnce(undefined);
    expect(await service.get(2, 1)).toBeNull();
  });
  it('rejects non-object and oversized payloads', () => {
    expect(DraftBodySchema.safeParse({ payload: [1] }).success).toBe(false);
    expect(DraftBodySchema.safeParse({ payload: { x: 'a'.repeat(200_001) } }).success).toBe(false);
    expect(DraftBodySchema.safeParse({ payload: { x: 1 } }).success).toBe(true);
  });
});
