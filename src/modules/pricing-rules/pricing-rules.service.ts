import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
import type {
  CatalogAttribute,
  ConditionInsert,
  ConditionRow,
  PricingRulesRepository,
  RuleFilter,
  RuleRow,
} from './pricing-rules.repository.js';
import type {
  ExceptionBody,
  RuleBody,
  RuleDto,
  RuleListQuery,
  RuleStatusBody,
} from './pricing-rules.schemas.js';

export interface PricingRulesServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: PricingRulesRepository;
}

/** `general` = /rules (quy tắc chung), `supplier` = /rule-exceptions (quy tắc riêng NCC/KS). */
export type RuleScope = RuleFilter['scope'];

const CATALOG_ATTRIBUTES = new Set<string>(['segment', 'season', 'star_tier', 'region']);
const CATALOG_LABEL: Record<CatalogAttribute, string> = {
  segment: 'Phân khúc',
  season: 'Mùa',
  star_tier: 'Hạng sao',
  region: 'Khu vực',
};
const VEHICLE_REGION_MESSAGE = 'Quy tắc xe phải chọn đúng một vùng miền: Miền Bắc, Miền Trung hoặc Miền Nam';

const toCondition = (c: ConditionRow): RuleDto['conditions'][number] => ({
  attribute: c.attribute as RuleDto['conditions'][number]['attribute'],
  operator: c.operator as RuleDto['conditions'][number]['operator'],
  ...(c.valueList && { values: c.valueList }),
  ...(c.value !== null && { value: Number(c.value) }),
  ...(c.maxValue !== null && { max: Number(c.maxValue) }),
});

export function toRuleDto(r: RuleRow, conditions: ConditionRow[]): RuleDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    kind: r.kind as RuleDto['kind'],
    serviceCategories: r.serviceCategories as RuleDto['serviceCategories'],
    supplierId: r.supplierId,
    value:
      r.valueMode && r.valueAmount !== null
        ? {
            mode: r.valueMode as 'PERCENT' | 'AMOUNT',
            amount: Number(r.valueAmount),
            ...(r.currency && { currency: r.currency as 'VND' | 'USD' }),
          }
        : null,
    focPolicy:
      r.focPaidQuantity && r.focFreeQuantity ? { paid: r.focPaidQuantity, free: r.focFreeQuantity } : null,
    minNights: r.minNights,
    conditions: conditions.filter((c) => c.ruleId === r.id).map(toCondition),
    validFrom: r.validFrom,
    validTo: r.validTo,
    status: r.status as RuleDto['status'],
    documentRef: r.documentRef,
    note: r.note,
    createdBy: r.createdBy,
    createdAt: new Date(r.createdAt).toISOString(),
    updatedAt: new Date(r.updatedAt).toISOString(),
  };
}

/** Cột của bảng pricing_rule từ body (chỉ giữ giá trị đúng loại, khớp CHECK DB). */
function ruleColumns(body: RuleBody | ExceptionBody) {
  const hasValue = body.kind !== 'FOC' && body.kind !== 'MIN_STAY' && body.value;
  return {
    name: body.name,
    kind: body.kind,
    serviceCategories: [...new Set(body.serviceCategories)],
    valueMode: hasValue ? body.value!.mode : null,
    valueAmount: hasValue ? body.value!.amount : null,
    currency: hasValue && body.value!.mode === 'AMOUNT' ? (body.value!.currency ?? null) : null,
    focPaidQuantity: body.kind === 'FOC' ? (body.focPolicy?.paid ?? null) : null,
    focFreeQuantity: body.kind === 'FOC' ? (body.focPolicy?.free ?? null) : null,
    minNights: body.kind === 'MIN_STAY' ? body.minNights : null,
    validFrom: body.validFrom,
    validTo: body.validTo,
    status: body.status,
    note: body.note,
    supplierId: 'supplierId' in body ? body.supplierId : null,
    documentRef: 'documentRef' in body ? body.documentRef : null,
  };
}

const conditionRows = (body: RuleBody): ConditionInsert[] =>
  body.conditions.map((c, i) => ({
    sortOrder: i,
    attribute: c.attribute,
    operator: c.operator,
    valueList: c.operator === 'in' ? (c.values ?? []) : null,
    value: c.operator === 'in' ? null : (c.value ?? null),
    maxValue: c.operator === 'between' ? (c.max ?? null) : null,
  }));

export function createPricingRulesService(deps: PricingRulesServiceDeps) {
  const { db, runInTx, repo } = deps;

  const load = async (executor: Executor, scope: RuleScope, id: number) => {
    const rule = await repo.findRule(executor, id);
    // Gọi nhầm nhóm endpoint (quy tắc riêng qua /rules và ngược lại) coi như không có.
    if (!rule || (scope === 'general') !== (rule.supplierId === null))
      throw new NotFoundError('quy tắc giá', id);
    return toRuleDto(rule, await repo.listConditions(executor, [id]));
  };

  /** NCC phải thuộc một trong các loại dịch vụ của quy tắc; id trong điều kiện danh mục phải có thật. */
  async function assertReferences(executor: Executor, body: RuleBody | ExceptionBody) {
    if ('supplierId' in body) {
      const supplier = await repo.supplierCategory(executor, body.supplierId);
      if (!supplier) throw new BusinessRuleError(`Không tìm thấy nhà cung cấp #${body.supplierId}`);
      if (!body.serviceCategories.includes(supplier.serviceCategory as RuleBody['serviceCategories'][number]))
        throw new BusinessRuleError(`${supplier.name} không thuộc loại dịch vụ của quy tắc`);
    }
    // Quy tắc chỉ cho vận chuyển dùng vùng miền (Miền Bắc/Trung/Nam) thay cho khu vực/quốc gia.
    // Quy tắc chung phải chọn đúng một vùng; ngoại lệ NCC được bỏ trống vì vùng đã cố định theo NCC.
    const transportOnly = body.serviceCategories.length === 1 && body.serviceCategories[0] === 'TRANSPORT';
    if (transportOnly && !('supplierId' in body)) {
      const regions = body.conditions.filter((c) => c.attribute === 'region');
      if (regions.length !== 1 || (regions[0]?.values?.length ?? 0) !== 1)
        throw new BusinessRuleError(VEHICLE_REGION_MESSAGE, [
          { location: 'body', path: 'conditions', message: VEHICLE_REGION_MESSAGE },
        ]);
    }
    const eventCodes = [
      ...new Set(body.conditions.filter((c) => c.attribute === 'event').flatMap((c) => c.values ?? [])),
    ];
    if (eventCodes.length) {
      const found = new Set(await repo.existingEventCodes(executor, eventCodes));
      const missing = eventCodes.find((code) => !found.has(code));
      if (missing) throw new BusinessRuleError(`Sự kiện "${missing}" không có trong danh mục`);
    }
    for (const c of body.conditions) {
      if (!CATALOG_ATTRIBUTES.has(c.attribute) || !c.values) continue;
      const ids = c.values.map(Number);
      if (ids.some((n) => !Number.isInteger(n) || n <= 0))
        throw new BusinessRuleError(
          `${c.attribute === 'region' && transportOnly ? 'Vùng miền' : CATALOG_LABEL[c.attribute as CatalogAttribute]}: id không hợp lệ`,
        );
      if (c.attribute === 'region' && transportOnly) {
        const found = new Set(await repo.existingVehicleRegionIds(executor, ids));
        const missing = ids.filter((n) => !found.has(n));
        if (missing.length > 0) throw new BusinessRuleError(`Vùng miền không tồn tại: ${missing.join(', ')}`);
        continue;
      }
      const attribute = c.attribute as CatalogAttribute;
      const found = new Set(await repo.existingCatalogIds(executor, attribute, ids));
      const missing = ids.filter((n) => !found.has(n));
      if (missing.length > 0)
        throw new BusinessRuleError(`${CATALOG_LABEL[attribute]} không tồn tại: ${missing.join(', ')}`);
    }
  }

  async function nextCode(executor: Executor) {
    const max = (await repo.maxCodeNumber(executor))?.maxNo ?? 0;
    return `QT-${String(Number(max) + 1).padStart(4, '0')}`;
  }

  return {
    list: async (scope: RuleScope, query: RuleListQuery) => {
      const rows = await repo.listRules(db, {
        scope,
        serviceCategory: query.serviceCategory,
        status: query.status,
        supplierId: scope === 'supplier' ? query.supplierId : undefined,
      });
      const conditions = await repo.listConditions(
        db,
        rows.map((r) => r.id),
      );
      return rows.map((r) => toRuleDto(r, conditions));
    },

    get: (scope: RuleScope, id: number) => load(db, scope, id),

    create: (actorId: number, body: RuleBody | ExceptionBody) =>
      runInTx(actorId, async (trx) => {
        await assertReferences(trx, body);
        const rule = await repo.insertRule(trx, {
          ...ruleColumns(body),
          code: await nextCode(trx),
          createdBy: actorId,
        });
        await repo.replaceConditions(trx, rule.id, conditionRows(body));
        return load(trx, rule.supplierId === null ? 'general' : 'supplier', rule.id);
      }),

    update: (actorId: number, scope: RuleScope, id: number, body: RuleBody | ExceptionBody) =>
      runInTx(actorId, async (trx) => {
        await load(trx, scope, id);
        await assertReferences(trx, body);
        await repo.updateRule(trx, id, ruleColumns(body));
        await repo.replaceConditions(trx, id, conditionRows(body));
        return load(trx, scope, id);
      }),

    setStatus: (actorId: number, scope: RuleScope, id: number, body: RuleStatusBody) =>
      runInTx(actorId, async (trx) => {
        await load(trx, scope, id);
        await repo.updateRule(trx, id, { status: body.status });
        return load(trx, scope, id);
      }),
  };
}

export type PricingRulesService = ReturnType<typeof createPricingRulesService>;
