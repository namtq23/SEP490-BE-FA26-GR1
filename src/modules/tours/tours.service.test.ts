import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { createToursService } from './tours.service.js';
import type { ToursRepository } from './tours.repository.js';
import { CreateTourSchema, DayInputSchema, TourQuerySchema } from './tours.schemas.js';
import { tripDocJobs } from '../ai/trips/trip-doc-jobs.js';

vi.mock('../ai/trips/trip-doc-jobs.js', () => ({
  tripDocJobs: { tour: vi.fn(async () => {}), quotation: vi.fn(async () => {}) },
}));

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
    creators: vi.fn().mockResolvedValue([]),
    copyCodes: vi.fn().mockResolvedValue([]),
    setStatus: vi.fn(),
    tourRequest: vi.fn().mockResolvedValue({ id: 1 }),
  } satisfies Record<keyof ToursRepository, unknown>;
  const dayRepo = { save: vi.fn(), reorder: vi.fn(), clear: vi.fn() };
  const tx = fakeTxRunner();
  const service = createToursService({ db: fakeDb, runInTx: tx.runInTx, repo, dayRepo });
  return { repo, dayRepo, tx, service };
}
describe('tour templates', () => {
  it('resolves createdBy=me to the caller and passes duration range to the repository', async () => {
    const { repo, service } = setup();
    repo.list.mockResolvedValue({ rows: [], total: 0 });
    await service.list(5, { page: 1, pageSize: 20, createdBy: 'me', minDays: 3, maxDays: 4 });
    expect(repo.list).toHaveBeenCalledWith(expect.anything(), 5, {
      page: 1,
      pageSize: 20,
      minDays: 3,
      maxDays: 4,
      createdById: 5,
    });
    await service.list(5, { page: 1, pageSize: 20, createdBy: '9' });
    expect(repo.list).toHaveBeenLastCalledWith(expect.anything(), 5, {
      page: 1,
      pageSize: 20,
      createdById: 9,
    });
  });
  it('validates the createdBy filter', () => {
    expect(TourQuerySchema.safeParse({ createdBy: 'abc' }).success).toBe(false);
    expect(TourQuerySchema.safeParse({ createdBy: 'me', minDays: '3' }).success).toBe(true);
  });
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
    await service.get(9, 1);
    expect(repo.find).toHaveBeenCalledWith(expect.anything(), 1, 9);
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
      code: 'TM-0001-BS1',
      createdBy: 2,
      status: 'ACTIVE',
      durationDays: 3,
      name: 'Huế Normal – Bản sao 1',
    });
    repo.copyCodes.mockResolvedValueOnce(['TM-0001-BS1', 'TM-0001-BS2']);
    await service.duplicate(9, 1, {});
    expect(tx.actors).toEqual([9]);
    // Nhân bản từ bản sao: đánh số tiếp theo tour gốc TM-0001, tên bỏ đuôi bản sao cũ.
    expect(repo.copyCodes).toHaveBeenCalledWith(expect.anything(), 'TM-0001');
    expect(repo.duplicate).toHaveBeenCalledWith(expect.anything(), 9, 1, {
      name: 'Huế Normal – Bản sao 3',
      code: 'TM-0001-BS3',
    });
  });
  it('uses a custom name and refuses archived templates', async () => {
    const { service, repo } = setup();
    repo.find.mockResolvedValueOnce({ id: 1, code: 'TM-0001', createdBy: 2, status: 'DRAFT', name: 'X' });
    await service.duplicate(2, 1, { name: 'Huế Premium' });
    expect(repo.duplicate).toHaveBeenLastCalledWith(expect.anything(), 2, 1, {
      name: 'Huế Premium',
      code: 'TM-0001-BS1',
    });
    repo.find.mockResolvedValueOnce({ id: 1, code: 'TM-0001', createdBy: 2, status: 'ARCHIVED', name: 'X' });
    await expect(service.duplicate(2, 1, {})).rejects.toMatchObject({ statusCode: 422 });
  });
  it('completes a template only when every day has a title and a service', async () => {
    const { service, repo } = setup();
    repo.find.mockResolvedValue({ id: 1, code: 'TM-0001', createdBy: 2, status: 'DRAFT', name: 'X' });
    repo.days.mockResolvedValueOnce([
      { dayNumber: 1, title: 'Huế', items: [{ id: 1 }] },
      { dayNumber: 2, title: '', items: [{ id: 2 }] },
      { dayNumber: 3, title: 'Hội An', items: [] },
    ]);
    await expect(service.setStatus(2, 1, { status: 'ACTIVE' })).rejects.toMatchObject({
      statusCode: 422,
      details: { days: [2, 3] },
    });
    expect(repo.setStatus).not.toHaveBeenCalled();
    repo.days.mockResolvedValueOnce([{ dayNumber: 1, title: 'Huế', items: [{ id: 1 }] }]);
    await service.setStatus(2, 1, { status: 'ACTIVE' });
    expect(repo.setStatus).toHaveBeenCalledWith(expect.anything(), 1, 'ACTIVE');
    // BE-AIR-05: chia sẻ tour → tạo việc nhúng tài liệu chuyến trong cùng transaction.
    expect(tripDocJobs.tour).toHaveBeenCalledWith(expect.anything(), 1);
    await expect(service.setStatus(9, 1, { status: 'DRAFT' })).rejects.toMatchObject({ statusCode: 403 });
  });
  it("lets an admin unpublish someone else's shared template but nothing else", async () => {
    const { service, repo } = setup();
    repo.find.mockResolvedValue({ id: 1, code: 'TM-0001', createdBy: 2, status: 'ACTIVE', name: 'X' });
    const findCalls = repo.find.mock.calls.length;
    await expect(service.setStatus(9, 1, { status: 'DRAFT' }, true)).resolves.toMatchObject({
      status: 'DRAFT',
    });
    expect(repo.setStatus).toHaveBeenLastCalledWith(expect.anything(), 1, 'DRAFT');
    // Không đọc lại theo người xem (tour Nháp của người khác sẽ 404 và làm hỏng giao dịch).
    expect(repo.find.mock.calls.length).toBe(findCalls + 1);
    // Không được chia sẻ hộ người khác.
    await expect(service.setStatus(9, 1, { status: 'ACTIVE' }, true)).rejects.toMatchObject({
      statusCode: 403,
    });
    repo.find.mockResolvedValue({ id: 1, code: 'TM-0001', createdBy: 2, status: 'DRAFT', name: 'X' });
    await expect(service.setStatus(9, 1, { status: 'DRAFT' }, true)).rejects.toMatchObject({
      statusCode: 422,
    });
  });
  it('lets the creator delete an unused template', async () => {
    const { service, repo, tx } = setup();
    await service.remove(2, 1);
    expect(tx.actors).toEqual([2]);
    expect(repo.remove).toHaveBeenCalledWith(expect.anything(), 1);
    expect(tripDocJobs.tour).toHaveBeenCalledWith(expect.anything(), 1, 'DELETE');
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
