import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { createToursService } from './tours.service.js';
import { copyName, type ToursRepository } from './tours.repository.js';
import { CreateTourSchema, DayInputSchema } from './tours.schemas.js';

function setup() {
  const repo = {
    list: vi.fn().mockResolvedValue({ rows: [], total: 0 }),
    find: vi.fn().mockResolvedValue({ id: 1, createdBy: 2, status: 'DRAFT', durationDays: 3 }),
    lock: vi.fn(),
    days: vi.fn().mockResolvedValue([]),
    create: vi.fn().mockResolvedValue(1),
    duplicate: vi.fn().mockResolvedValue(7),
    derivedQuotationCount: vi.fn().mockResolvedValue(0),
    remove: vi.fn(),
    update: vi.fn(),
    resize: vi.fn(),
  } satisfies Record<keyof ToursRepository, unknown>;
  const dayRepo = { save: vi.fn() };
  const tx = fakeTxRunner();
  const service = createToursService({ db: fakeDb, runInTx: tx.runInTx, repo, dayRepo });
  return { repo, dayRepo, tx, service };
}
describe('tour templates', () => {
  it('does not accept unsupported header fields or incomplete day lists', () => {
    expect(CreateTourSchema.safeParse({ name: 'Tour', durationDays: 2, dayTitles: ['A'] }).success).toBe(
      false,
    );
    expect(
      CreateTourSchema.safeParse({ name: 'Tour', durationDays: 1, dayTitles: ['A'], durationNights: 0 })
        .success,
    ).toBe(false);
  });
  it('rejects duplicate retained service IDs', () => {
    const item = { id: 1, description: 'A', serviceCategory: 'DINING', quantity: 1, unit: 'khách' };
    expect(DayInputSchema.safeParse({ title: '', description: null, items: [item, item] }).success).toBe(
      false,
    );
  });
  it('creates and reads inside an actor transaction', async () => {
    const { service, repo, tx } = setup();
    await service.create(2, { name: 'Tour', durationDays: 1, dayTitles: ['A'] });
    expect(tx.actors).toEqual([2]);
    expect(repo.create).toHaveBeenCalledWith(expect.anything(), 2, expect.objectContaining({ name: 'Tour' }));
  });
  it('lets any seller read a shared template', async () => {
    const { service, repo } = setup();
    await service.get(1);
    expect(repo.find).toHaveBeenCalledWith(expect.anything(), 1);
  });
  it('refuses edits from someone other than the creator', async () => {
    const { service, dayRepo, repo } = setup();
    await expect(service.saveDay(9, 1, 1, { title: '', description: null, items: [] })).rejects.toMatchObject(
      { statusCode: 403 },
    );
    await expect(service.update(9, 1, { name: 'X', durationDays: 3 })).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(dayRepo.save).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
  });
  it('lets another seller duplicate a shared template into their own copy', async () => {
    const { service, repo, tx } = setup();
    repo.find.mockResolvedValueOnce({
      id: 1,
      createdBy: 2,
      status: 'DRAFT',
      durationDays: 3,
      name: 'Huế Normal',
    });
    await service.duplicate(9, 1, {});
    expect(tx.actors).toEqual([9]);
    expect(repo.duplicate).toHaveBeenCalledWith(expect.anything(), 9, 1, 'Huế Normal (bản sao)');
  });
  it('uses a custom name and refuses archived templates', async () => {
    const { service, repo } = setup();
    repo.find.mockResolvedValueOnce({ id: 1, createdBy: 2, status: 'DRAFT', durationDays: 3, name: 'X' });
    await service.duplicate(2, 1, { name: 'Huế Premium' });
    expect(repo.duplicate).toHaveBeenLastCalledWith(expect.anything(), 2, 1, 'Huế Premium');
    repo.find.mockResolvedValueOnce({ id: 1, createdBy: 2, status: 'ARCHIVED', durationDays: 3, name: 'X' });
    await expect(service.duplicate(2, 1, {})).rejects.toMatchObject({ statusCode: 422 });
  });
  it('keeps a copy name within 255 characters', () => {
    expect(copyName('a'.repeat(255))).toHaveLength(255);
    expect(copyName('a'.repeat(255)).endsWith(' (bản sao)')).toBe(true);
  });
  it('lets the creator delete an unused template', async () => {
    const { service, repo, tx } = setup();
    await service.remove(2, 1);
    expect(tx.actors).toEqual([2]);
    expect(repo.remove).toHaveBeenCalledWith(expect.anything(), 1);
  });
  it("refuses deleting someone else's template or one already used for quotations", async () => {
    const { service, repo } = setup();
    await expect(service.remove(9, 1)).rejects.toMatchObject({ statusCode: 403 });
    repo.derivedQuotationCount.mockResolvedValueOnce(2);
    await expect(service.remove(2, 1)).rejects.toMatchObject({ statusCode: 409 });
    expect(repo.remove).not.toHaveBeenCalled();
  });
  it('does not expose a quotation tour', async () => {
    const { service, repo, dayRepo } = setup();
    repo.find.mockResolvedValueOnce(undefined);
    await expect(service.saveDay(2, 1, 1, { title: '', description: null, items: [] })).rejects.toMatchObject(
      { statusCode: 404 },
    );
    expect(dayRepo.save).not.toHaveBeenCalled();
  });
  it('refuses removing a day with existing content', async () => {
    const { service, repo } = setup();
    repo.days.mockResolvedValueOnce([
      { id: 3, dayNumber: 3, title: 'Ngày cuối', description: null, items: [] },
    ]);
    await expect(service.update(2, 1, { name: 'Tour', durationDays: 2 })).rejects.toMatchObject({
      statusCode: 422,
    });
    expect(repo.resize).not.toHaveBeenCalled();
  });
  it('deletes empty trailing days before decreasing duration', async () => {
    const { service, repo } = setup();
    await service.update(2, 1, { name: 'Tour', durationDays: 2 });
    expect(repo.resize.mock.invocationCallOrder[0]).toBeLessThan(repo.update.mock.invocationCallOrder[0]!);
  });
  it('increases duration before inserting extra days', async () => {
    const { service, repo } = setup();
    await service.update(2, 1, { name: 'Tour', durationDays: 4 });
    expect(repo.update.mock.invocationCallOrder[0]).toBeLessThan(repo.resize.mock.invocationCallOrder[0]!);
  });
  it('rejects a day beyond tour duration', async () => {
    const { service, dayRepo } = setup();
    await expect(service.saveDay(2, 1, 4, { title: '', description: null, items: [] })).rejects.toMatchObject(
      { statusCode: 422 },
    );
    expect(dayRepo.save).not.toHaveBeenCalled();
  });
});
