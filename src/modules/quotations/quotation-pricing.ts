import { BusinessRuleError } from '../../shared/errors/index.js';

/** Logic thuần (không DB) để điền mặc định giá/số lượng cho một dòng báo giá. */

export interface QuotationCurrency {
  currencyCode: string;
  exchangeRateBaseCurrency: string;
  exchangeRate: number;
  markupPercent: number | null;
}

export interface PriceRef {
  netPrice: number | null;
  currencyCode: string;
  pricingUnit: string;
}

export interface ItemPricingInput {
  quantity: number;
  supplierFocQuantity: number;
  unit?: string;
  costQuantity?: number;
  saleQuantity?: number;
  sourceUnitPrice?: number | null;
  sourceCurrencyCode?: string | null;
  conversionRate?: number | null;
  costUnitPrice?: number;
  unitPrice?: number;
}

export interface ItemPricing {
  unit: string;
  costQuantity: number;
  saleQuantity: number;
  sourceUnitPrice: number | null;
  sourceCurrencyCode: string | null;
  conversionRate: number | null;
  costUnitPrice: number;
  /** Giá vốn trước quy tắc giá. Chưa có engine (BE-RUL-03) thì bằng costUnitPrice. */
  baseCostUnitPrice: number;
  unitPrice: number;
  currencyCode: string;
}

export const round = (value: number, digits: number) => {
  const f = 10 ** digits;
  return Math.round((value + Number.EPSILON) * f) / f;
};

/** Tỷ giá quy đổi 1 đơn vị tiền nguồn → tiền báo giá; null nếu không suy ra được. */
export function deriveConversionRate(source: string, q: QuotationCurrency): number | null {
  if (source === q.currencyCode) return 1;
  if (source === q.exchangeRateBaseCurrency) return 1 / q.exchangeRate;
  return null;
}

export function resolveItemPricing(
  input: ItemPricingInput,
  q: QuotationCurrency,
  price?: PriceRef,
): ItemPricing {
  const unit = input.unit ?? price?.pricingUnit;
  if (!unit) throw new BusinessRuleError('Thiếu đơn vị tính (unit) cho dòng báo giá');

  const sourceUnitPrice = input.sourceUnitPrice ?? price?.netPrice ?? null;
  const sourceCurrencyCode =
    input.sourceCurrencyCode ?? price?.currencyCode ?? (sourceUnitPrice !== null ? q.currencyCode : null);
  const conversionRate =
    input.conversionRate ?? (sourceCurrencyCode ? deriveConversionRate(sourceCurrencyCode, q) : null);

  let costUnitPrice = input.costUnitPrice;
  if (costUnitPrice === undefined) {
    if (sourceUnitPrice === null)
      throw new BusinessRuleError('Thiếu giá vốn: cần costUnitPrice hoặc giá nguồn');
    if (conversionRate === null) {
      throw new BusinessRuleError(
        `Không suy ra được tỷ giá ${sourceCurrencyCode} → ${q.currencyCode}: nhập conversionRate`,
      );
    }
    costUnitPrice = round(sourceUnitPrice * conversionRate, 6);
  }

  const unitPrice = input.unitPrice ?? round(costUnitPrice * (1 + (q.markupPercent ?? 0) / 100), 6);

  return {
    unit,
    costQuantity: input.costQuantity ?? Math.max(input.quantity - input.supplierFocQuantity, 0),
    saleQuantity: input.saleQuantity ?? input.quantity,
    sourceUnitPrice,
    sourceCurrencyCode,
    conversionRate: conversionRate === null ? null : round(conversionRate, 12),
    costUnitPrice,
    baseCostUnitPrice: costUnitPrice,
    unitPrice,
    currencyCode: q.currencyCode,
  };
}
