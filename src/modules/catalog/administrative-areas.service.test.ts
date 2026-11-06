import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import type { AdministrativeAreasRepository } from './administrative-areas.repository.js';
import { areaCodeFromName, createAdministrativeAreasService } from './administrative-areas.service.js';

const row = { id: 5, countryId: 1, countryName: 'Vietnam', code: 'QUANG-NINH', name: 'Quảng Ninh', areaType: 'PROVINCE' };

function setup(overrides: Partial<Record<keyof AdministrativeAreasRepository, unknown>> = {}) {
  const repo = {
    list: vi.fn().mockResolvedValue([row]),
    find: vi.fn().mockResolvedValue(row),
    findByCode: vi.fn().mockResolvedValue(undefined),
    countryExists: vi.fn().mockResolvedValue(true),
    insert: vi.fn().mockResolvedValue({ id: 5 }),
    usage: vi.fn().mockResolvedValue({ exemptions: 0, addresses: 0, children: 0 }),
    remove: vi.fn(),
    ...overrides,
  } as unknown as AdministrativeAreasRepository;
  const tx = fakeTxRunner();
  return { service: createAdministrativeAreasService({ db: fakeDb, runInTx: tx.runInTx, repo }), repo };
}

describe('administrative-areas.service', () => {
  it('sinh mã từ tên có dấu', () => {
    expect(areaCodeFromName('Quảng Ninh')).toBe('QUANG-NINH');
    expect(areaCodeFromName('  Đà Nẵng ')).toBe('DA-NANG');
    expect(areaCodeFromName('Hà Nội (test)')).toBe('HA-NOI-TEST');
  });

  it('tạo khu vực với mã tự sinh', async () => {
    const { service, repo } = setup();
    await expect(
      service.create(1, { countryId: 1, name: 'Quảng Ninh', areaType: 'PROVINCE' }),
    ).resolves.toMatchObject({ id: 5 });
    expect(repo.insert).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ code: 'QUANG-NINH', countryId: 1 }),
    );
  });

  it('422 khi quốc gia không tồn tại; 409 khi trùng mã', async () => {
    const noCountry = setup({ countryExists: vi.fn().mockResolvedValue(false) });
    await expect(
      noCountry.service.create(1, { countryId: 9, name: 'X', areaType: 'PROVINCE' }),
    ).rejects.toMatchObject({ statusCode: 422 });
    const dup = setup({ findByCode: vi.fn().mockResolvedValue({ id: 2 }) });
    await expect(
      dup.service.create(1, { countryId: 1, name: 'Quảng Ninh', areaType: 'PROVINCE' }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it('409 khi xoá khu vực đang dùng; xoá được khi chưa dùng', async () => {
    const used = setup({ usage: vi.fn().mockResolvedValue({ exemptions: 1, addresses: 0, children: 0 }) });
    await expect(used.service.remove(1, 5)).rejects.toMatchObject({ statusCode: 409 });
    expect(used.repo.remove).not.toHaveBeenCalled();
    const free = setup();
    await free.service.remove(1, 5);
    expect(free.repo.remove).toHaveBeenCalled();
  });

  it('404 khi xoá khu vực không tồn tại', async () => {
    const { service } = setup({ find: vi.fn().mockResolvedValue(undefined) });
    await expect(service.remove(1, 99)).rejects.toMatchObject({ statusCode: 404 });
  });
});
