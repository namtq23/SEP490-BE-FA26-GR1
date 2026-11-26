import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import type { VisaExemptionsRepository } from './visa-exemptions.repository.js';
import { createVisaExemptionsService } from './visa-exemptions.service.js';
import { supplierDocJobs } from '../ai/sources/supplier-doc-jobs.js';

vi.mock('../ai/sources/supplier-doc-jobs.js', () => ({
  supplierDocJobs: {
    contract: vi.fn(async () => {}),
    addendum: vi.fn(async () => {}),
    priceSheet: vi.fn(async () => {}),
    servicePrices: vi.fn(async () => {}),
    beforeDeactivate: vi.fn(async () => {}),
    survey: vi.fn(async () => {}),
    feedback: vi.fn(async () => {}),
    visa: vi.fn(async () => {}),
    visaCountry: vi.fn(async () => {}),
  },
}));

const exemption = (areaId: number) => ({
  id: areaId * 10,
  countryId: 1,
  administrativeAreaId: areaId,
  administrativeAreaName: `Khu vực ${areaId}`,
  nationalityCountryId: 5,
  nationalityCountryName: 'Trung Quốc',
  documentType: 'BORDER_PASS',
  maxStayDays: 15,
  note: null,
  disabled: false,
});

function setup(overrides: Partial<Record<keyof VisaExemptionsRepository, unknown>> = {}) {
  const repo = {
    areasExist: vi.fn(async (_db: unknown, ids: number[]) => ids.filter((id) => id < 100)),
    activeFor: vi.fn(async () => [exemption(1)]),
    findArea: vi.fn().mockResolvedValue({ id: 1, countryId: 1 }),
    countryExists: vi.fn().mockResolvedValue(true),
    insert: vi.fn().mockResolvedValue({ id: 10 }),
    find: vi.fn().mockResolvedValue(exemption(1)),
    ...overrides,
  } as unknown as VisaExemptionsRepository;
  const tx = fakeTxRunner();
  return { service: createVisaExemptionsService({ db: fakeDb, runInTx: tx.runInTx, repo }), repo };
}

describe('visa-exemptions.service', () => {
  it('không cần visa khi mọi khu vực đều được miễn', async () => {
    const { service } = setup();
    await expect(service.requirements(5, [1])).resolves.toMatchObject({
      visaRequired: false,
      notExemptAreaIds: [],
    });
  });

  it('cần visa nếu có ít nhất một khu vực chưa được miễn', async () => {
    const { service } = setup();
    const r = await service.requirements(5, [1, 2]);
    expect(r.visaRequired).toBe(true);
    expect(r.notExemptAreaIds).toEqual([2]);
    expect(r.exemptions).toHaveLength(1);
  });

  it('khu vực không có dòng miễn đang dùng (đã ngừng dùng) thì cần visa', async () => {
    const { service } = setup({ activeFor: vi.fn().mockResolvedValue([]) });
    await expect(service.requirements(5, [1])).resolves.toMatchObject({
      visaRequired: true,
      notExemptAreaIds: [1],
    });
  });

  it('422 khi khu vực không tồn tại', async () => {
    const { service } = setup();
    await expect(service.requirements(5, [1, 999])).rejects.toMatchObject({
      statusCode: 422,
      details: { administrativeAreaIds: [999] },
    });
  });

  it('tạo miễn: lấy nước đến theo khu vực; 422 khi quốc tịch không tồn tại', async () => {
    const { service, repo } = setup();
    await service.create(1, { administrativeAreaId: 1, nationalityCountryId: 5, documentType: 'BORDER_PASS' });
    expect(repo.insert).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ countryId: 1, administrativeAreaId: 1 }),
    );
    expect(supplierDocJobs.visaCountry).toHaveBeenCalledWith(expect.anything(), 1);
    const bad = setup({ countryExists: vi.fn().mockResolvedValue(false) });
    await expect(
      bad.service.create(1, { administrativeAreaId: 1, nationalityCountryId: 99, documentType: 'OTHER' }),
    ).rejects.toMatchObject({ statusCode: 422 });
  });

  it('tạo miễn cho mọi quốc tịch: không kiểm tra quốc tịch, lưu null', async () => {
    const { service, repo } = setup();
    await service.create(1, { administrativeAreaId: 1, documentType: 'OTHER' });
    expect(repo.countryExists).not.toHaveBeenCalled();
    expect(repo.insert).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ countryId: 1 }));
    const explicitNull = setup();
    await explicitNull.service.create(1, {
      administrativeAreaId: 1,
      nationalityCountryId: null,
      documentType: 'OTHER',
    });
    expect(explicitNull.repo.countryExists).not.toHaveBeenCalled();
  });

  it('dòng miễn mọi quốc tịch làm khu vực không cần visa', async () => {
    const anyone = { ...exemption(1), nationalityCountryId: null, nationalityCountryName: null };
    const { service } = setup({ activeFor: vi.fn().mockResolvedValue([anyone]) });
    await expect(service.requirements(77, [1])).resolves.toMatchObject({
      visaRequired: false,
      notExemptAreaIds: [],
    });
  });
});
