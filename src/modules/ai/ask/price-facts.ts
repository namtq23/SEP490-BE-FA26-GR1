import type { Executor } from '../../../db/database.js';
import { pricesRepository } from '../../prices/prices.repository.js';
import type { ToolSource } from './ask-sources.js';
import { askScopeRepository } from './ask-scope.repository.js';

/** Mỗi NCC tối đa 8 dòng Kho giá; tối đa 3 NCC một câu hỏi (giữ prompt gọn). */
const PRICE_ROWS_PER_SUPPLIER = 8;
const MAX_PRICE_SUPPLIERS = 3;

const money = (v: number | string | null | undefined, ccy: string) =>
  v == null ? null : `${Number(v).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} ${ccy}`;
const line = (label: string, v: string | number | null | undefined) =>
  v == null || v === '' ? [] : [`${label}: ${v}`];

export interface PriceFactsInput {
  supplierIds: number[];
  /** Loại dịch vụ người hỏi được xem trong Kho giá; null = mọi loại (prices.repository.repositoryAccess). */
  categories: string[] | null;
  date: string;
  marketSegmentId: number | null;
}

/**
 * Nguồn có cấu trúc cho câu hỏi số liệu (spec BE-AQA §5 bước 4, ý định PRICE_FACT): Kho giá
 * (`getServicePrices`) và quy tắc giá đang bật (`getRulesForSupplier`) của các NCC trong phạm vi, ở ngày hỏi.
 * BE tự gọi (không để model tự nhớ giá); mỗi kết quả là một nguồn được đánh số như đoạn tài liệu.
 */
export async function loadPriceFacts(db: Executor, input: PriceFactsInput): Promise<ToolSource[]> {
  const supplierIds = input.supplierIds.slice(0, MAX_PRICE_SUPPLIERS);
  if (!supplierIds.length) return [];
  const out: ToolSource[] = [];
  for (const supplierId of supplierIds) {
    const { rows } = await pricesRepository.searchRepository(
      db,
      {
        page: 1,
        pageSize: PRICE_ROWS_PER_SUPPLIER,
        supplierId,
        date: input.date,
        ...(input.marketSegmentId ? { marketSegmentId: input.marketSegmentId } : {}),
      },
      input.categories,
    );
    for (const r of rows) {
      const ccy = r.currencyCode ?? '';
      const title = `Kho giá · ${r.supplierName} · ${r.serviceName ?? 'dịch vụ'} · ${input.date}`;
      const content = [
        title,
        ...line('Giá NET', `${money(r.netPrice, ccy)}/${r.pricingUnit}`),
        ...line('Giá chung (biểu giá NCC)', money(r.unitPrice, ccy)),
        ...line('Giá riêng cho BBK', money(r.offerPrice, ccy)),
        ...line('Phụ thu phòng đơn', money(r.singleSupplement, ccy)),
        ...line(
          'FOC',
          r.focPaidQuantity && r.focFreeQuantity ? `${r.focPaidQuantity}+${r.focFreeQuantity}` : null,
        ),
        ...line('Giá km phát sinh', money(r.extraKmPrice, ccy)),
        `Hiệu lực: ${r.validFrom} → ${r.validTo}`,
        ...line('Hợp đồng', r.contractNumber),
        ...line('Điều kiện', r.conditions?.trim() || null),
      ].join('\n');
      out.push({
        sourceType: 'PRICE_REPOSITORY',
        sourceId: Number(r.id),
        tool: 'getServicePrices',
        title,
        content,
        validTo: r.validTo ? String(r.validTo) : null,
        open: { kind: 'PRICE', servicePriceId: Number(r.id) },
      });
    }
  }

  const suppliers = await askScopeRepository.suppliers(db, supplierIds);
  const categories = [...new Set(suppliers.map((s) => s.serviceCategory))].filter(
    (c) => !input.categories || input.categories.includes(c),
  );
  const rules = await askScopeRepository.rules(db, { supplierIds, categories, date: input.date });
  for (const r of rules) {
    const value =
      r.valueAmount == null
        ? null
        : r.valueMode === 'PERCENT'
          ? `${Number(r.valueAmount)}%`
          : money(r.valueAmount, r.currency ?? '');
    const title = `Quy tắc ${r.code} · ${r.name}`;
    const content = [
      title,
      `Loại: ${r.kind}`,
      ...line('Giá trị', value),
      ...line(
        'FOC',
        r.focPaidQuantity && r.focFreeQuantity ? `${r.focPaidQuantity}+${r.focFreeQuantity}` : null,
      ),
      ...line('Số đêm tối thiểu', r.minNights),
      `Áp cho: ${r.supplierName ?? `quy tắc chung (${r.serviceCategories.join(', ')})`}`,
      `Hiệu lực: ${r.validFrom} → ${r.validTo}`,
      ...line('Ghi chú', r.note?.trim() || null),
    ].join('\n');
    out.push({
      sourceType: 'PRICING_RULE',
      sourceId: r.id,
      tool: 'getRulesForSupplier',
      title,
      content,
      validTo: String(r.validTo),
      open: { kind: 'RULE', ruleId: r.id },
    });
  }
  return out;
}
