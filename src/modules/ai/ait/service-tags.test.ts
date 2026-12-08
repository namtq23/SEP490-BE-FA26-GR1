import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Kysely } from 'kysely';
import type { DB } from '../../../db/database.js';
import type { TxRunner } from '../../../db/transaction.js';
import { serviceTagsRepository as repo } from './service-tags.repository.js';
import { opinionsRepository } from './opinions.repository.js';
import { AddTagSchema, SuggestTagsSchema } from './service-tags.schemas.js';
import { createServiceTagsService } from './service-tags.service.js';

vi.mock('./service-tags.repository.js', () => ({
  serviceTagsRepository: Object.fromEntries(
    ['targetExists', 'list', 'find', 'add', 'review', 'restaurant', 'menus'].map((k) => [k, vi.fn()]),
  ),
}));
vi.mock('./opinions.repository.js', () => ({ opinionsRepository: { queue: vi.fn() } }));

describe('service tags with fake model', () => {
  const db = {} as Kysely<DB>;
  const runInTx: TxRunner = (_actor, fn) => fn(db as never);
  const callModel = vi.fn();
  const service = createServiceTagsService({ db, runInTx, core: { callModel } });
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(repo.targetExists).mockResolvedValue(true);
    vi.mocked(repo.restaurant).mockResolvedValue({ id: 7, name: 'Nhà hàng', cuisineType: 'chay' });
    vi.mocked(repo.menus).mockResolvedValue([
      { name: 'Set chay', menuContent: 'Đậu hũ, rau', menuItems: null },
    ]);
    vi.mocked(opinionsRepository.queue).mockResolvedValue({ id: 11 });
    callModel.mockResolvedValue({ tags: [{ tag: 'VEGETARIAN_OK', evidence: 'Set chay' }] });
  });
  it('manual tags are confirmed and attributed to the requesting manager', async () => {
    await service.add(3, { targetType: 'RESTAURANT', targetId: 7, tag: 'VEGETARIAN_OK' });
    expect(repo.add).toHaveBeenCalledWith(
      db,
      { targetType: 'RESTAURANT', targetId: 7 },
      expect.objectContaining({ source: 'MANUAL', status: 'CONFIRMED', decidedBy: 3 }),
    );
  });
  it('AI tags remain suggested, never confirmed automatically', async () => {
    await service.process(7, 0);
    expect(repo.add).toHaveBeenCalledWith(
      db,
      { targetType: 'RESTAURANT', targetId: 7 },
      expect.objectContaining({ source: 'AI', status: 'SUGGESTED' }),
    );
    expect(callModel).toHaveBeenCalledWith(expect.objectContaining({ feature: 'AIT_TAG', userId: null }));
  });
  it('does not change tag storage after a model failure', async () => {
    callModel.mockRejectedValueOnce(new Error('provider unavailable'));
    await expect(service.process(7, 0)).rejects.toThrow('provider unavailable');
    expect(repo.add).not.toHaveBeenCalled();
  });
  it('queues each restaurant once within the transaction', async () => {
    await service.suggest(3, [7, 7]);
    expect(opinionsRepository.queue).toHaveBeenCalledTimes(1);
    expect(opinionsRepository.queue).toHaveBeenCalledWith(db, 'SERVICE_TAG', 7);
  });
  it('rejects IDs outside the service catalogue', async () => {
    vi.mocked(repo.targetExists).mockResolvedValue(false);
    await expect(service.add(3, { targetType: 'RESTAURANT', targetId: 999, tag: 'HALAL' })).rejects.toThrow();
    expect(repo.add).not.toHaveBeenCalled();
  });
  it('rejects unknown tags and batches exceeding50 resources', () => {
    expect(
      AddTagSchema.safeParse({ targetType: 'RESTAURANT', targetId: 7, tag: 'UNVERIFIED_DIET' }).success,
    ).toBe(false);
    expect(
      SuggestTagsSchema.safeParse({
        targetType: 'RESTAURANT',
        targetIds: Array.from({ length: 51 }, (_, n) => n + 1),
      }).success,
    ).toBe(false);
  });
});
