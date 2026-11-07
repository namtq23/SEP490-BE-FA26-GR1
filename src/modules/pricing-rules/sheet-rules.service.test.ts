import { describe, expect, it, vi } from 'vitest';
import { fakeDb } from '../../../test/helpers/fakes.js';
import { NotFoundError } from '../../shared/errors/index.js';
import type { SheetRulesRepository } from './sheet-rules.repository.js';
import { createSheetRulesService } from './sheet-rules.service.js';

const sheet = {
  id: 3,
  supplierId: 3,
  serviceType: 'hotel',
  seasonId: 2,
  countryId: 1,
  vehicleRegionId: 101 as number | null,
  periodFrom: '2026-10-01',
  periodTo: '2026-12-31',
};
const rule = {
  id: 6,
  code: 'QT-0006',
  name: 'Ưu đãi đoàn từ 20 khách',
  kind: 'DISCOUNT',
  serviceCategories: ['ACCOMMODATION'],
  supplierId: 3,
  valueMode: 'PERCENT',
  valueAmount: -10,
  currency: null,
  focPaidQuantity: null,
  focFreeQuantity: null,
  minNights: null,
  validFrom: '2026-10-01',
  validTo: '2026-12-31',
  status: 'ACTIVE',
  documentRef: null,
  note: null,
  createdBy: 4,
  createdAt: new Date(),
  updatedAt: new Date(),
};

function setup(sheetRow: typeof sheet | null = sheet) {
  const repo = {
    findSheet: vi.fn().mockResolvedValue(sheetRow ?? undefined),
    hotelStarTierIds: vi.fn().mockResolvedValue([1]),
    pricedSegmentIds: vi.fn().mockResolvedValue([1, 2]),
    candidateRuleIds: vi.fn().mockResolvedValue([6]),
  } as unknown as SheetRulesRepository;
  const rules = {
    findRulesByIds: vi.fn().mockResolvedValue([rule]),
    listConditions: vi
      .fn()
      .mockResolvedValue([
        {
          id: 1,
          ruleId: 6,
          sortOrder: 0,
          attribute: 'group_size',
          operator: 'gte',
          valueList: null,
          value: 20,
          maxValue: null,
        },
      ]),
  };
  return { service: createSheetRulesService({ db: fakeDb, repo, rules }), repo };
}

describe('sheetRules.service', () => {
  it('404s for an unknown price sheet', async () => {
    await expect(setup(null).service.forSheet(99)).rejects.toThrow(NotFoundError);
  });

  it('queries candidates by the sheet category, supplier and period', async () => {
    const { service, repo } = setup();
    await service.forSheet(3);
    expect(repo.candidateRuleIds).toHaveBeenCalledWith(fakeDb, {
      category: 'ACCOMMODATION',
      supplierId: 3,
      from: '2026-10-01',
      to: '2026-12-31',
    });
  });

  it('maps vehicle serviceType to TRANSPORT when querying candidate rules', async () => {
    const { service, repo } = setup({
      ...sheet,
      serviceType: 'vehicle',
    });
    await service.forSheet(3);
    expect(repo.candidateRuleIds).toHaveBeenCalledWith(fakeDb, {
      category: 'TRANSPORT',
      supplierId: 3,
      from: '2026-10-01',
      to: '2026-12-31',
    });
  });

  it('uses the vehicle region as the sheet context for vehicle price sheets', async () => {
    const { service } = setup({ ...sheet, serviceType: 'vehicle' });
    const result = await service.forSheet(3);
    expect(result.context).toMatchObject({ regionId: 101 });
  });

  it('returns the context and matched rules with pending booking conditions', async () => {
    const result = await setup().service.forSheet(3);
    expect(result.context).toMatchObject({ starTierIds: [1], segmentIds: [1, 2], regionId: 1 });
    expect(result.rules).toEqual([
      expect.objectContaining({
        source: 'SUPPLIER',
        segmentIds: [1, 2],
        pendingConditions: [{ attribute: 'group_size', operator: 'gte', value: 20 }],
      }),
    ]);
  });
});
