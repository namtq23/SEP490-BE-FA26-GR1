import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { BusinessRuleError, ForbiddenError, NotFoundError } from '../../shared/errors/index.js';
import type { PricingRulesRepository } from './pricing-rules.repository.js';
import { ExceptionBodySchema, RuleBodySchema } from './pricing-rules.schemas.js';
import { createPricingRulesService, OUT_OF_DEPARTMENT, VISA_RULE_MESSAGE } from './pricing-rules.service.js';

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

type Access = { roles: string[]; departments: string[] };
function setup(overrides: Partial<Record<keyof PricingRulesRepository, unknown>> & { access?: Access } = {}) {
  const { access: actorAccess, ...repoOverrides } = overrides;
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
    countAdjustments: vi.fn().mockResolvedValue(0),
    deleteRule: vi.fn(),
    listQuotationUsages: vi.fn().mockResolvedValue([]),
    ...repoOverrides,
  } as unknown as PricingRulesRepository;
  const tx = fakeTxRunner();
  const access = vi.fn().mockResolvedValue(actorAccess ?? { roles: ['TONG_QUAN'], departments: [] });
  return {
    service: createPricingRulesService({
      db: fakeDb,
      runInTx: tx.runInTx,
      repo,
      access,
      // Giả lập "sale phụ trách mã khách" bằng người tạo của dòng usage trong test.
      canManage: async (_db, q, actorId) => (q as { createdBy?: number }).createdBy === actorId,
    }),
    repo,
    tx,
  };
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

  it('deletes a rule never applied to a quotation', async () => {
    const { service, repo } = setup();
    await service.remove(4, 'general', 7);
    expect(repo.deleteRule).toHaveBeenCalledWith(expect.anything(), 7);
  });

  it('refuses to delete a rule already applied to quotation lines (409)', async () => {
    const { service, repo } = setup({ countAdjustments: vi.fn().mockResolvedValue(3) });
    await expect(service.remove(4, 'general', 7)).rejects.toMatchObject({
      statusCode: 409,
      details: { quotationItems: 3 },
    });
    expect(repo.deleteRule).not.toHaveBeenCalled();
  });

  it('does not delete a supplier rule through /rules', async () => {
    const { service, repo } = setup({ findRule: vi.fn().mockResolvedValue({ ...row, supplierId: 3 }) });
    await expect(service.remove(4, 'general', 7)).rejects.toThrow(NotFoundError);
    expect(repo.deleteRule).not.toHaveBeenCalled();
  });

  describe('phạm vi bộ phận', () => {
    const luuTru = { access: { roles: ['QUAN_LY'], departments: ['LUU_TRU'] } };
    const nhaHang = { access: { roles: ['QUAN_LY'], departments: ['NHA_HANG_CANH_DIEM'] } };

    it('lets a department manager write rules of their own services', async () => {
      const { service, repo } = setup(luuTru);
      await service.create(4, body());
      await service.setStatus(4, 'general', 7, { status: 'PAUSED' });
      await service.remove(4, 'general', 7);
      expect(repo.deleteRule).toHaveBeenCalled();
    });

    it('blocks a manager from rules of another department (create, toggle, edit, delete)', async () => {
      const { service, repo } = setup(nhaHang);
      await expect(service.create(4, body())).rejects.toThrow(OUT_OF_DEPARTMENT);
      await expect(service.setStatus(4, 'general', 7, { status: 'PAUSED' })).rejects.toThrow(ForbiddenError);
      await expect(service.update(4, 'general', 7, body({ serviceCategories: ['DINING'] }))).rejects.toThrow(
        ForbiddenError,
      );
      await expect(service.remove(4, 'general', 7)).rejects.toThrow(ForbiddenError);
      expect(repo.insertRule).not.toHaveBeenCalled();
      expect(repo.updateRule).not.toHaveBeenCalled();
      expect(repo.deleteRule).not.toHaveBeenCalled();
    });

    it('lets Tổng quản write rules of every department', async () => {
      const { service, repo } = setup({ access: { roles: ['TONG_QUAN'], departments: ['BAN_GIAM_DOC'] } });
      await service.setStatus(4, 'general', 7, { status: 'PAUSED' });
      await service.create(4, body({ serviceCategories: ['DINING'] }));
      expect(repo.insertRule).toHaveBeenCalled();
    });
  });

  it("lists current quotations only, counting others' drafts and inactive ones", async () => {
    const usage = (id: number, status: string, createdBy: number, currentVersionId: number | null = id) => ({
      id,
      quotationNumber: `Q${id}`,
      versionNumber: 1,
      status,
      startDate: '2026-12-10',
      endDate: '2026-12-12',
      createdBy,
      currencyCode: 'USD',
      partnerName: 'Demo',
      tourName: 'Hà Nội – Hạ Long 3N2Đ',
      archivedAt: null as Date | null,
      currentVersionId,
      itemCount: '2',
      enabled: true,
      totalDelta: '-12.50',
    });
    const { service } = setup({
      listQuotationUsages: vi.fn().mockResolvedValue([
        usage(1, 'SENT', 9),
        usage(2, 'DRAFT', 4, null),
        usage(3, 'DRAFT', 9, null),
        usage(4, 'CANCELLED', 9, null),
        usage(5, 'SENT', 9, 6), // bản cũ: mã báo giá đã có bản mới hơn được gửi / xác nhận
        { ...usage(7, 'CONFIRMED', 9), archivedAt: new Date() },
      ]),
    });
    const res = await service.quotations(4, 'general', 7);
    expect(res.quotations.map((q) => q.id)).toEqual([1, 2]);
    expect(res.hiddenDrafts).toBe(1);
    expect(res.inactive).toBe(3);
    expect(res.quotations[0]).toMatchObject({ itemCount: 2, totalDelta: -12.5 });
    expect(res.quotations[0]).not.toHaveProperty('createdBy');
    expect(res.quotations[0]).not.toHaveProperty('currentVersionId');
  });

  it('UC-D09: refuses to create or edit a visa rule, but an old one can still be paused or deleted', async () => {
    const { service, repo } = setup({
      findRule: vi.fn().mockResolvedValue({ ...row, serviceCategories: ['VISA'] }),
    });
    await expect(service.create(4, body({ serviceCategories: ['VISA'] }))).rejects.toThrow(VISA_RULE_MESSAGE);
    await expect(service.update(4, 'general', 7, body({ serviceCategories: ['VISA'] }))).rejects.toThrow(
      BusinessRuleError,
    );
    expect(repo.insertRule).not.toHaveBeenCalled();
    await service.setStatus(4, 'general', 7, { status: 'PAUSED' });
    await service.remove(4, 'general', 7);
    expect(repo.deleteRule).toHaveBeenCalled();
  });
});
