import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { NotFoundError } from '../../shared/errors/index.js';
import type { ContractKindsRepository } from './contract-kinds.repository.js';
import { createContractKindsService } from './contract-kinds.service.js';

const kind = {
  id: 5,
  code: 'OFFER',
  name: 'Phụ lục offer',
  description: null,
  isAddendum: true,
  sortOrder: 5,
  disabled: false,
};

function setup(overrides: Partial<Record<keyof ContractKindsRepository, unknown>> = {}) {
  const repo = {
    list: vi.fn().mockResolvedValue([kind]),
    find: vi.fn().mockResolvedValue(kind),
    findByCode: vi.fn().mockResolvedValue(undefined),
    maxSortOrder: vi.fn().mockResolvedValue({ maxSort: 4 }),
    insert: vi.fn(async (_db: unknown, v: Record<string, unknown>) => ({ ...kind, ...v })),
    update: vi.fn().mockResolvedValue(kind),
    remove: vi.fn(),
    countContractsByKind: vi.fn().mockResolvedValue([]),
    countAddendaByKind: vi.fn().mockResolvedValue([]),
    ...overrides,
  } as unknown as ContractKindsRepository;
  const tx = fakeTxRunner();
  return { service: createContractKindsService({ db: fakeDb, runInTx: tx.runInTx, repo }), repo, tx };
}

describe('contractKinds.service', () => {
  it('counts contracts and addenda using each kind', async () => {
    const { service } = setup({
      countContractsByKind: vi.fn().mockResolvedValue([{ kind: 'OFFER', total: 2 }]),
      countAddendaByKind: vi.fn().mockResolvedValue([{ kind: 'OFFER', total: 3 }]),
    });
    await expect(service.list()).resolves.toEqual([expect.objectContaining({ usageCount: 5 })]);
  });

  it('puts a new kind at the end of the list', async () => {
    const { service, repo } = setup();
    await service.create(4, { code: 'LONGSTAY', name: 'HĐ dài hạn', description: null, isAddendum: false });
    expect(repo.insert).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ sortOrder: 5 }));
  });

  it('rejects a duplicate code', async () => {
    const { service, repo } = setup({ findByCode: vi.fn().mockResolvedValue(kind) });
    await expect(
      service.create(4, { code: 'OFFER', name: 'Trùng', description: null, isAddendum: true }),
    ).rejects.toThrow(/đã có/);
    expect(repo.insert).not.toHaveBeenCalled();
  });

  it('blocks deleting a kind that contracts still use', async () => {
    const { service, repo } = setup({
      countContractsByKind: vi.fn().mockResolvedValue([{ kind: 'OFFER', total: 1 }]),
    });
    await expect(service.remove(4, 5)).rejects.toThrow(/hãy khoá loại này/);
    expect(repo.remove).not.toHaveBeenCalled();
  });

  it('deletes an unused kind', async () => {
    const { service, repo } = setup();
    await service.remove(4, 5);
    expect(repo.remove).toHaveBeenCalledWith(expect.anything(), 5);
  });

  it('404 on an unknown id', async () => {
    const { service } = setup({ find: vi.fn().mockResolvedValue(undefined) });
    await expect(service.setStatus(4, 99, { disabled: true })).rejects.toThrow(NotFoundError);
  });
});
