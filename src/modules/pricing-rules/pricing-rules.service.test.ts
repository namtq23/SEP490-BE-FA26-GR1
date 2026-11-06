import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
import type { PricingRulesRepository } from './pricing-rules.repository.js';
import { ExceptionBodySchema, RuleBodySchema } from './pricing-rules.schemas.js';
import { createPricingRulesService } from './pricing-rules.service.js';

const row = {
  id: 7,
  code: 'QT-0007',
  name: 'Phụ thu cuối tuần',
  kind: 'SURCHARGE',
  serviceCategories: ['ACCOMMODATION'],
  supplierId: null as number | null,
  valueMode: 'PERCENT' as string | null,
  valueAmount: 15 as number | null,
  currency: null as string | null,
  focPaidQuantity: null as number | null,
  focFreeQuantity: null as number | null,
  minNights: null as number | null,
  validFrom: '2026-10-01',
  validTo: '2026-12-31',
  status: 'ACTIVE',
  documentRef: null as string | null,
  note: null as string | null,
  createdBy: 4,
  createdAt: new Date('2026-10-24T08:00:00Z'),
  updatedAt: new Date('2026-10-24T08:00:00Z'),
};
const weekend = {
  id: 1,
  ruleId: 7,
  sortOrder: 0,
  attribute: 'weekday',
  operator: 'in',
  valueList: ['5', '6'],
  value: null,
  maxValue: null,
};

const body = (over: Record<string, unknown> = {}) =>
  RuleBodySchema.parse({
    name: 'Phụ thu cuối tuần',
    kind: 'SURCHARGE',
    serviceCategories: ['ACCOMMODATION'],
    value: { mode: 'PERCENT', amount: 15 },
    conditions: [{ attribute: 'weekday', operator: 'in', values: ['5', '6'] }],
    validFrom: '2026-10-01',
    validTo: '2026-12-31',
    ...over,
  });

function setup(overrides: Partial<Record<keyof PricingRulesRepository, unknown>> = {}) {
  const repo = {
    listRules: vi.fn().mockResolvedValue([row]),
    findRule: vi.fn().mockResolvedValue(row),
    listConditions: vi.fn().mockResolvedValue([weekend]),
    maxCodeNumber: vi.fn().mockResolvedValue({ maxNo: 6 }),
    insertRule: vi.fn(async (_db: unknown, v: Record<string, unknown>) => ({ ...row, ...v })),
    updateRule: vi.fn().mockResolvedValue(row),
    replaceConditions: vi.fn(),
    supplierCategory: vi
      .fn()
      .mockResolvedValue({ id: 3, name: 'KS Phố Cổ', serviceCategory: 'ACCOMMODATION' }),
    existingCatalogIds: vi.fn(async (_db: unknown, _a: string, ids: number[]) => ids),
    existingVehicleRegionIds: vi.fn(async (_db: unknown, ids: number[]) => ids),
    ...overrides,
  } as unknown as PricingRulesRepository;
  const tx = fakeTxRunner();
  return { service: createPricingRulesService({ db: fakeDb, runInTx: tx.runInTx, repo }), repo, tx };
}

describe('pricingRules schemas — giá trị theo loại', () => {
  const issues = (over: Record<string, unknown>) =>
    RuleBodySchema.safeParse({ ...body(), ...over }).error?.issues.map((i) => i.message) ?? [];

  it('requires a signed value matching the kind', () => {
    expect(issues({ kind: 'DISCOUNT', value: { mode: 'PERCENT', amount: 10 } })).toContain(
      'Giảm giá phải là số âm',
    );
    expect(issues({ kind: 'SURCHARGE', value: { mode: 'PERCENT', amount: -5 } })).toContain(
      'Phụ thu phải là số dương',
    );
    expect(issues({ value: null })).toContain('Nhập giá trị điều chỉnh');
    expect(issues({ kind: 'MARKUP', value: { mode: 'AMOUNT', amount: 5, currency: 'VND' } })).toContain(
      'Markup chỉ tính theo %',
    );
    expect(issues({ value: { mode: 'AMOUNT', amount: 50000 } })).toContain('Chọn tiền tệ cho số tiền');
  });

  it('requires FOC policy / min nights for those kinds, without a value', () => {
    expect(issues({ kind: 'FOC', value: null })).toContain('Nhập chính sách FOC (số trả / số miễn)');
    expect(issues({ kind: 'MIN_STAY', value: null })).toContain('Nhập số đêm tối thiểu');
    expect(issues({ kind: 'FOC', value: null, focPolicy: { paid: 15, free: 1 } })).toEqual([]);
  });

  it('checks dates and condition operators', () => {
    expect(issues({ validFrom: '2027-01-01' })).toContain('Ngày kết thúc phải sau ngày bắt đầu');
    expect(issues({ conditions: [{ attribute: 'group_size', operator: 'in', values: ['20'] }] })).toContain(
      'Toán tử không hợp lệ cho group_size',
    );
    expect(
      issues({ conditions: [{ attribute: 'nights', operator: 'between', value: 5, max: 2 }] }),
    ).toContain('Cận trên phải ≥ cận dưới');
  });

  it('does not allow markup on a supplier exception', () => {
    const markup = { ...body(), kind: 'MARKUP', supplierId: 3, value: { mode: 'PERCENT', amount: 12 } };
    expect(ExceptionBodySchema.safeParse(markup).error?.issues.map((i) => i.message)).toContain(
      'Ngoại lệ nhà cung cấp không có loại Markup',
    );
    expect(RuleBodySchema.safeParse({ ...markup, supplierId: undefined }).success).toBe(true);
  });

  it('requires a supplier for an exception', () => {
    expect(ExceptionBodySchema.safeParse(body()).success).toBe(false);
    expect(ExceptionBodySchema.safeParse({ ...body(), supplierId: 3 }).success).toBe(true);
  });
});

describe('pricingRules.service', () => {
  it('lists rules with their conditions mapped to the API shape', async () => {
    const { service, repo } = setup();
    const [rule] = await service.list('general', { serviceCategory: 'ACCOMMODATION' });
    expect(repo.listRules).toHaveBeenCalledWith(fakeDb, expect.objectContaining({ scope: 'general' }));
    expect(rule).toMatchObject({
      code: 'QT-0007',
      value: { mode: 'PERCENT', amount: 15 },
      focPolicy: null,
      conditions: [{ attribute: 'weekday', operator: 'in', values: ['5', '6'] }],
      createdAt: '2026-10-24T08:00:00.000Z',
    });
  });

  it('creates with the next QT code inside a transaction and stores conditions', async () => {
    const { service, repo, tx } = setup();
    await service.create(4, body());
    expect(tx.actors).toEqual([4]);
    expect(repo.insertRule).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ code: 'QT-0007', createdBy: 4, supplierId: null, valueAmount: 15 }),
    );
    expect(repo.replaceConditions).toHaveBeenCalledWith(expect.anything(), 7, [
      expect.objectContaining({ attribute: 'weekday', valueList: ['5', '6'], value: null }),
    ]);
  });

  it('drops the value of a FOC rule and keeps only its policy', async () => {
    const { service, repo } = setup();
    await service.create(4, body({ kind: 'FOC', value: null, focPolicy: { paid: 15, free: 1 } }));
    expect(repo.insertRule).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        valueMode: null,
        valueAmount: null,
        focPaidQuantity: 15,
        focFreeQuantity: 1,
      }),
    );
  });

  it('rejects a supplier outside the rule service categories', async () => {
    const { service, repo } = setup({
      supplierCategory: vi.fn().mockResolvedValue({ id: 9, name: 'Xe Hùng', serviceCategory: 'TRANSPORT' }),
    });
    const ex = ExceptionBodySchema.parse({ ...body(), supplierId: 9 });
    await expect(service.create(4, ex)).rejects.toThrow(BusinessRuleError);
    expect(repo.insertRule).not.toHaveBeenCalled();
  });

  it('accepts a transport supplier when serviceCategory includes TRANSPORT', async () => {
    const { service, repo } = setup({
      findRule: vi.fn().mockResolvedValue({ ...row, supplierId: 9 }),
      supplierCategory: vi.fn().mockResolvedValue({ id: 9, name: 'Xe Hùng', serviceCategory: 'TRANSPORT' }),
    });
    const ex = ExceptionBodySchema.parse({
      ...body(),
      serviceCategories: ['TRANSPORT'],
      supplierId: 9,
      conditions: [{ attribute: 'region', operator: 'in', values: ['101'] }],
    });
    await expect(service.create(4, ex)).resolves.toBeDefined();
    expect(repo.insertRule).toHaveBeenCalled();
  });

  it('requires general TRANSPORT rules to pick exactly one vehicle region', async () => {
    const { service, repo } = setup();
    await expect(service.create(4, body({ serviceCategories: ['TRANSPORT'] }))).rejects.toThrow(
      'Quy tắc xe phải chọn đúng một vùng miền: Miền Bắc, Miền Trung hoặc Miền Nam',
    );
    const twoRegions = body({
      serviceCategories: ['TRANSPORT'],
      conditions: [{ attribute: 'region', operator: 'in', values: ['101', '102'] }],
    });
    await expect(service.create(4, twoRegions)).rejects.toThrow('Quy tắc xe phải chọn đúng một vùng miền');
    expect(repo.insertRule).not.toHaveBeenCalled();
  });

  it('checks TRANSPORT region ids against the vehicle region catalog', async () => {
    const { service, repo } = setup({
      existingVehicleRegionIds: vi.fn().mockResolvedValue([101]),
    });
    const valid = body({
      serviceCategories: ['TRANSPORT'],
      conditions: [{ attribute: 'region', operator: 'in', values: ['101'] }],
    });
    await expect(service.create(4, valid)).resolves.toBeDefined();
    expect(repo.existingVehicleRegionIds).toHaveBeenCalledWith(expect.anything(), [101]);
    expect(repo.existingCatalogIds).not.toHaveBeenCalled();

    const unknown = body({
      serviceCategories: ['TRANSPORT'],
      conditions: [{ attribute: 'region', operator: 'in', values: ['999'] }],
    });
    await expect(service.create(4, unknown)).rejects.toThrow('Vùng miền không tồn tại: 999');
  });

  it('rejects catalog ids that do not exist', async () => {
    const { service } = setup({ existingCatalogIds: vi.fn().mockResolvedValue([1]) });
    const withSegments = body({
      conditions: [{ attribute: 'segment', operator: 'in', values: ['1', '99'] }],
    });
    await expect(service.create(4, withSegments)).rejects.toThrow('Phân khúc không tồn tại: 99');
  });

  it('keeps /rules and /rule-exceptions apart', async () => {
    const { service } = setup({ findRule: vi.fn().mockResolvedValue({ ...row, supplierId: 3 }) });
    await expect(service.get('general', 7)).rejects.toThrow(NotFoundError);
    await expect(service.get('supplier', 7)).resolves.toMatchObject({ supplierId: 3 });
  });

  it('replaces conditions on update and pauses via setStatus', async () => {
    const { service, repo } = setup();
    await service.update(4, 'general', 7, body({ conditions: [] }));
    expect(repo.replaceConditions).toHaveBeenCalledWith(expect.anything(), 7, []);
    await service.setStatus(4, 'general', 7, { status: 'PAUSED' });
    expect(repo.updateRule).toHaveBeenLastCalledWith(expect.anything(), 7, { status: 'PAUSED' });
  });
});
