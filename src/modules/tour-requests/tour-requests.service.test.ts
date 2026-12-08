import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import {
  BusinessRuleError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../shared/errors/index.js';
import { Permission } from '../../shared/permissions.js';
import type { TourRequestsRepository } from './tour-requests.repository.js';
import { createTourRequestsService } from './tour-requests.service.js';

const row = {
  id: 1,
  partnerAgentId: 7,
  partnerCode: 'DL-001',
  partnerName: 'Đối tác A',
  requestCode: 'YC-001',
  startDate: '2027-03-01',
  adultCount: 20,
  childCount: 5,
  guestCount: 25,
  requirements: null,
  createdAt: '2026-11-20T03:00:00.000Z',
  tourCount: 0,
  latestTourId: null,
  partnerOwnerUserId: 1,
};

/** Người xem không bị giới hạn theo sale phụ trách (vd Trưởng BP / nhân viên giá). */
const viewer = { id: 1 };
/** Sale: chỉ thấy mã khách mình phụ trách. */
const sale = (id: number) => ({ id, permissions: new Set([Permission.QuotationManage]) });

function setup(
  overrides: Partial<Record<keyof TourRequestsRepository, unknown>> = {},
  assertCanQuoteFor = vi.fn().mockResolvedValue(undefined),
) {
  const repo = {
    list: vi.fn().mockResolvedValue({ rows: [row], total: 1 }),
    get: vi.fn().mockResolvedValue(row),
    lock: vi.fn().mockResolvedValue({ id: 1 }),
    codeOwner: vi.fn().mockResolvedValue(undefined),
    partner: vi.fn().mockResolvedValue({ id: 7 }),
    create: vi.fn().mockResolvedValue({ id: 1 }),
    setCode: vi.fn().mockResolvedValue(undefined),
    update: vi.fn().mockResolvedValue(undefined),
    remove: vi.fn().mockResolvedValue(undefined),
    existingAreaIds: vi.fn(async (_db: unknown, ids: number[]) => ids),
    starTier: vi.fn().mockResolvedValue({ id: 2 }),
    marketSegment: vi.fn().mockResolvedValue({ id: 3 }),
    replaceAreas: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as TourRequestsRepository;
  const tx = fakeTxRunner();
  return {
    service: createTourRequestsService({ db: fakeDb, runInTx: tx.runInTx, repo, assertCanQuoteFor }),
    assertCanQuoteFor,
    repo,
    tx,
  };
}

const input = {
  partnerAgentId: 7,
  requestCode: 'YC-001',
  startDate: null,
  adultCount: 20,
  childCount: 5,
  requirements: null,
};

describe('tour-requests.service', () => {
  it('lists requests with paging metadata', async () => {
    const page = await setup().service.list({ page: 1, pageSize: 20 }, viewer);
    expect(page.data).toHaveLength(1);
    expect(page.meta).toMatchObject({ page: 1, pageSize: 20, total: 1, totalPages: 1 });
  });

  it('rejects an unknown partner', async () => {
    const { service, repo } = setup({ partner: vi.fn().mockResolvedValue(undefined) });
    await expect(service.create(1, input)).rejects.toBeInstanceOf(BusinessRuleError);
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('rejects a duplicate request code', async () => {
    const { service } = setup({ codeOwner: vi.fn().mockResolvedValue({ id: 2 }) });
    await expect(service.create(1, input)).rejects.toBeInstanceOf(ConflictError);
  });

  it('auto-generates YC-<id> when no code is given', async () => {
    const { service, repo } = setup({ create: vi.fn().mockResolvedValue({ id: 42 }) });
    const { requestCode: _omit, ...noCode } = input;
    await service.create(1, noCode);
    expect(repo.create).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ requestCode: expect.stringMatching(/^TMP-/) }),
    );
    expect(repo.setCode).toHaveBeenCalledWith(expect.anything(), 42, 'YC-00042');
  });

  it('adds a suffix when the generated code was already typed by hand', async () => {
    const codeOwner = vi.fn(async (_db: unknown, code: string) =>
      code === 'YC-00042' ? { id: 3 } : undefined,
    );
    const { service, repo } = setup({ create: vi.fn().mockResolvedValue({ id: 42 }), codeOwner });
    const { requestCode: _omit, ...noCode } = input;
    await service.create(1, noCode);
    expect(repo.setCode).toHaveBeenCalledWith(expect.anything(), 42, 'YC-00042-2');
  });

  it('creates inside a transaction and returns the detail row', async () => {
    const { service, repo, tx } = setup();
    const created = await service.create(1, input);
    expect(tx.actors).toEqual([1]);
    expect(repo.create).toHaveBeenCalledWith(expect.anything(), input);
    expect(created).toEqual(row);
  });

  it('404s when updating a missing request', async () => {
    const { service } = setup({ lock: vi.fn().mockResolvedValue(undefined) });
    await expect(service.update(viewer, 99, { requirements: 'x' })).rejects.toBeInstanceOf(NotFoundError);
  });

  it('allows the same code when it belongs to the request being updated', async () => {
    const { service, repo } = setup({ codeOwner: vi.fn().mockResolvedValue({ id: 1 }) });
    await expect(service.update(viewer, 1, { requestCode: 'YC-001' })).resolves.toEqual(row);
    expect(repo.update).toHaveBeenCalledWith(expect.anything(), 1, { requestCode: 'YC-001' });
  });

  it('blocks deleting a request that already has tours', async () => {
    const { service, repo } = setup({ get: vi.fn().mockResolvedValue({ ...row, tourCount: 2 }) });
    await expect(service.remove(viewer, 1)).rejects.toBeInstanceOf(BusinessRuleError);
    expect(repo.remove).not.toHaveBeenCalled();
  });

  it('deletes a request that has no tours', async () => {
    const { service, repo } = setup();
    await service.remove(viewer, 1);
    expect(repo.remove).toHaveBeenCalledWith(expect.anything(), 1);
  });

  describe('BE-AIR-03 fields', () => {
    const aiInput = { ...input, areaIds: [1, 17, 37], starTierId: 2, marketSegmentId: 3, guideCount: 2 };

    it('saves the areas of a new request in the same transaction', async () => {
      const { service, repo } = setup();
      await service.create(1, aiInput);
      expect(repo.create).toHaveBeenCalledWith(expect.anything(), aiInput);
      expect(repo.replaceAreas).toHaveBeenCalledWith(expect.anything(), 1, [1, 17, 37]);
    });

    it('does not touch areas when areaIds is not sent', async () => {
      const { service, repo } = setup();
      await service.update(viewer, 1, { nights: 3 });
      expect(repo.replaceAreas).not.toHaveBeenCalled();
    });

    it('replaces areas on update, an empty list clears them', async () => {
      const { service, repo } = setup();
      await service.update(viewer, 1, { areaIds: [] });
      expect(repo.replaceAreas).toHaveBeenCalledWith(expect.anything(), 1, []);
    });

    it('rejects unknown areas, star tiers and market segments', async () => {
      const unknownArea = setup({ existingAreaIds: vi.fn().mockResolvedValue([1]) });
      await expect(unknownArea.service.create(1, aiInput)).rejects.toThrow(
        'Tỉnh/thành không tồn tại: 17, 37.',
      );
      expect(unknownArea.repo.create).not.toHaveBeenCalled();
      const unknownTier = setup({ starTier: vi.fn().mockResolvedValue(undefined) });
      await expect(unknownTier.service.update(viewer, 1, { starTierId: 9 })).rejects.toBeInstanceOf(
        BusinessRuleError,
      );
      const unknownSegment = setup({ marketSegment: vi.fn().mockResolvedValue(undefined) });
      await expect(unknownSegment.service.create(1, aiInput)).rejects.toBeInstanceOf(BusinessRuleError);
    });
  });

  describe('sale phụ trách mã khách (specs/truong-bp-sale)', () => {
    it('a sale lists only requests of partners they own', async () => {
      const { service, repo } = setup();
      await service.list({ page: 1, pageSize: 20 }, sale(5));
      expect(repo.list).toHaveBeenCalledWith(expect.anything(), { page: 1, pageSize: 20 }, 5);
      await service.list({ page: 1, pageSize: 20 }, viewer);
      expect(repo.list).toHaveBeenLastCalledWith(expect.anything(), { page: 1, pageSize: 20 }, undefined);
    });

    it("another sale's request is 404 for get, update and delete", async () => {
      const { service, repo } = setup();
      await expect(service.getFor(sale(5), 1)).rejects.toBeInstanceOf(NotFoundError);
      await expect(service.update(sale(5), 1, { nights: 2 })).rejects.toBeInstanceOf(NotFoundError);
      await expect(service.remove(sale(5), 1)).rejects.toBeInstanceOf(NotFoundError);
      expect(repo.update).not.toHaveBeenCalled();
      await expect(service.getFor(sale(1), 1)).resolves.toEqual(row);
    });

    it('creating or moving a request to a partner the sale does not own is blocked', async () => {
      const deny = vi.fn().mockRejectedValue(new ForbiddenError('Mã khách này do sale khác phụ trách.'));
      const { service, repo } = setup({}, deny);
      await expect(service.create(5, input)).rejects.toBeInstanceOf(ForbiddenError);
      expect(repo.create).not.toHaveBeenCalled();
      await expect(service.update(sale(1), 1, { partnerAgentId: 8 })).rejects.toBeInstanceOf(ForbiddenError);
      await service.update(sale(1), 1, { partnerAgentId: 7 }); // cùng mã khách: không kiểm tra lại
      expect(deny).toHaveBeenCalledTimes(2);
    });
  });
});
