import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import type { AdministrativeAreasRepository } from './administrative-areas.repository.js';
import { CreateAdministrativeAreaBodySchema, UpdateAdministrativeAreaBodySchema } from './administrative-areas.schemas.js';
import { areaCodeFromName, areaNameKey, createAdministrativeAreasService } from './administrative-areas.service.js';

const row = { id: 5, countryId: 1, countryName: 'Vietnam', code: 'QUANG-NINH', name: 'Quảng Ninh', areaType: 'PROVINCE' };

function setup(overrides: Partial<Record<keyof AdministrativeAreasRepository, unknown>> = {}) {
  const repo = {
    list: vi.fn().mockResolvedValue([row]),
    find: vi.fn().mockResolvedValue(row),
    findByCode: vi.fn().mockResolvedValue(undefined),
    countryExists: vi.fn().mockResolvedValue(true),
    insert: vi.fn().mockResolvedValue({ id: 5 }),
    usage: vi.fn().mockResolvedValue({ exemptions: 0, addresses: 0, children: 0, suppliers: 0 }),
    remove: vi.fn(),
    rename: vi.fn(),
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
    const { service, repo } = setup({ list: vi.fn().mockResolvedValue([]) });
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
    const used = setup({ usage: vi.fn().mockResolvedValue({ exemptions: 0, addresses: 0, children: 0, suppliers: 1 }) });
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

  it('khoá so sánh tên bỏ dấu, hoa thường, khoảng trắng', () => {
    expect(areaNameKey('Phú Quốc')).toBe(areaNameKey('  phú   QUỐC '));
    expect(areaNameKey('Phú Quốc')).toBe(areaNameKey('Phu Quoc'));
    expect(areaNameKey('Đà Nẵng')).toBe('da nang');
  });

  it('409 khi tạo khu vực trùng tên (khác hoa thường/dấu) trong cùng quốc gia', async () => {
    const { service, repo } = setup({
      list: vi.fn().mockResolvedValue([{ ...row, id: 7, name: 'Phú Quốc' }]),
    });
    await expect(
      service.create(1, { countryId: 1, name: 'phú quốc', areaType: 'PROVINCE' }),
    ).rejects.toMatchObject({ statusCode: 409, details: { existingId: 7, existingName: 'Phú Quốc' } });
    expect(repo.insert).not.toHaveBeenCalled();
  });

  it('đổi tên: bỏ qua chính nó, 409 khi trùng khu vực khác, 404 khi không có', async () => {
    const own = setup({ list: vi.fn().mockResolvedValue([row]) });
    await expect(own.service.rename(1, 5, { name: 'Quảng Ninh' })).resolves.toBeDefined();
    expect(own.repo.rename).toHaveBeenCalledWith(expect.anything(), 5, 'Quảng Ninh');
    const other = setup({ list: vi.fn().mockResolvedValue([{ ...row, id: 9, name: 'Hạ Long' }]) });
    await expect(other.service.rename(1, 5, { name: 'hạ long' })).rejects.toMatchObject({ statusCode: 409 });
    const missing = setup({ find: vi.fn().mockResolvedValue(undefined) });
    await expect(missing.service.rename(1, 99, { name: 'X1' })).rejects.toMatchObject({ statusCode: 404 });
  });

  it('kiểm tra tên khu vực nhập vào', () => {
    const parse = (name: string) => UpdateAdministrativeAreaBodySchema.safeParse({ name });
    expect(parse('  Quảng   Ninh ')).toMatchObject({ success: true, data: { name: 'Quảng Ninh' } });
    expect(parse("Cô Tô (đảo)").success).toBe(true);
    expect(parse('Móng Cái,Quảng Ninh').success).toBe(false);
    expect(parse('Móng Cái / Quảng Ninh').success).toBe(false);
    expect(parse('A').success).toBe(false);
    expect(parse('123').success).toBe(false);
    expect(parse('   ').success).toBe(false);
    expect(CreateAdministrativeAreaBodySchema.safeParse({ countryId: 1, name: 'Hà Nội' }).success).toBe(true);
  });
});
