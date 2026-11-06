import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import type { VisaTypesRepository } from './visa-types.repository.js';
import { createVisaTypesService } from './visa-types.service.js';

const row = { id: 1, code: 'EVISA', name: 'eVisa', description: null, usageCount: '2' };

function setup(overrides: Partial<Record<keyof VisaTypesRepository, unknown>> = {}) {
  const repo = {
    list: vi.fn().mockResolvedValue([row]),
    find: vi.fn().mockResolvedValue(row),
    findByCode: vi.fn().mockResolvedValue(undefined),
    usageCount: vi.fn().mockResolvedValue(0),
    insert: vi.fn().mockResolvedValue({ id: 1 }),
    update: vi.fn(),
    remove: vi.fn(),
    ...overrides,
  } as unknown as VisaTypesRepository;
  const tx = fakeTxRunner();
  return { service: createVisaTypesService({ db: fakeDb, runInTx: tx.runInTx, repo }), repo };
}

describe('visa-types.service', () => {
  it('list trả usageCount dạng số', async () => {
    const { service } = setup();
    await expect(service.list()).resolves.toEqual([{ ...row, usageCount: 2 }]);
  });

  it('tạo loại mới', async () => {
    const { service, repo } = setup();
    await expect(service.create(1, { code: 'EVISA', name: 'eVisa', description: null })).resolves.toMatchObject({
      id: 1,
      usageCount: 2,
    });
    expect(repo.insert).toHaveBeenCalled();
  });

  it('409 khi trùng mã khi tạo', async () => {
    const { service, repo } = setup({ findByCode: vi.fn().mockResolvedValue({ id: 9, code: 'EVISA' }) });
    await expect(service.create(1, { code: 'EVISA', name: 'X', description: null })).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(repo.insert).not.toHaveBeenCalled();
  });

  it('sửa: giữ nguyên mã của chính nó không báo trùng; trùng mã loại khác thì 409', async () => {
    const own = setup({ findByCode: vi.fn().mockResolvedValue({ id: 1, code: 'EVISA' }) });
    await expect(own.service.update(1, 1, { code: 'EVISA', name: 'eVisa 30 ngày' })).resolves.toBeDefined();
    const other = setup({ findByCode: vi.fn().mockResolvedValue({ id: 2, code: 'EVISA' }) });
    await expect(other.service.update(1, 1, { code: 'EVISA' })).rejects.toMatchObject({ statusCode: 409 });
  });

  it('404 khi sửa hoặc xoá loại không tồn tại', async () => {
    const { service } = setup({ find: vi.fn().mockResolvedValue(undefined) });
    await expect(service.update(1, 99, { name: 'X' })).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.remove(1, 99)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('409 khi xoá loại đang có dịch vụ visa', async () => {
    const { service, repo } = setup({ usageCount: vi.fn().mockResolvedValue(3) });
    await expect(service.remove(1, 1)).rejects.toMatchObject({
      statusCode: 409,
      details: { visaServiceCount: 3 },
    });
    expect(repo.remove).not.toHaveBeenCalled();
  });

  it('xoá được loại chưa dùng', async () => {
    const { service, repo } = setup();
    await service.remove(1, 1);
    expect(repo.remove).toHaveBeenCalled();
  });
});
