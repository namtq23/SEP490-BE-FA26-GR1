import type { RuleDto } from '../../pricing-rules/pricing-rules.schemas.js';

/** Kiểu vào/ra của engine áp quy tắc giá (docs/specs/spec-be-rul/SPEC.md §6). Không phụ thuộc DB. */

export type EngineRule = Pick<
  RuleDto,
  | 'id'
  | 'code'
  | 'name'
  | 'kind'
  | 'serviceCategories'
  | 'supplierId'
  | 'value'
  | 'focPolicy'
  | 'minNights'
  | 'conditions'
  | 'validFrom'
  | 'validTo'
  | 'status'
>;

export interface EngineQuotation {
  startDate: string;
  endDate: string;
  /** Mốc xét `days_before` (ngày tạo bản gốc). */
  pricingDate: string;
  payingGuestCount: number;
  focGuestCount: number;
  marketSegmentId: number;
  currencyCode: string;
  exchangeRateBaseCurrency: string;
  exchangeRate: number;
  markupPercent: number | null;
  /** true = FOC NCC trừ cả vào SL tính bán (lợi ích chuyển cho khách). Bỏ trống = false. */
  supplierFocToCustomer?: boolean;
}

export interface EngineSeason {
  id: number;
  startDate: string;
  endDate: string;
  priority: number;
  disabled: boolean;
}

export interface EngineEvent {
  code: string;
  disabled: boolean;
  ranges: { from: string; to: string }[];
}

export interface EngineSegment {
  markupMin: number | null;
  markupMax: number | null;
}

export type Mode = 'AUTO' | 'MANUAL';

/** Quyết định bật/tắt của Sale đã lưu cho (dòng, quy tắc). */
export interface RuleDecision {
  isEnabled: boolean;
  disabledReason: string | null;
  decidedBy: number | null;
  decidedAt: string | null;
}

export interface EngineItem {
  id: number;
  itemType: string;
  priceSource: string;
  serviceCategory: string | null;
  /** Ngày lịch trình; null = chưa phân ngày. */
  dayNumber: number | null;
  supplierId: number | null;
  /** Hạng sao của KS của dòng (rỗng nếu không phải KS). */
  starTierIds: number[];
  /** Khu vực của NCC; dịch vụ xe là vùng miền. */
  regionId: number | null;
  quantity: number;
  occurrenceCount: number;
  costQuantity: number;
  saleQuantity: number;
  supplierFocQuantity: number;
  focMode: Mode;
  /** FOC ghi trên ô giá Kho giá (`service_price.foc_*`). */
  priceFocPolicy: { paid: number; free: number } | null;
  baseCostUnitPrice: number;
  salePriceMode: Mode;
  /** Giá bán hiện tại (giữ nguyên khi MANUAL). */
  unitPrice: number;
  /** Dòng đang được cộng vào tổng (is_applied và thuộc phương án đang chọn). */
  included: boolean;
  decisions: Map<number, RuleDecision>;
  /** E1-06: số phòng đơn của dòng lưu trú (Sale nhập). Bỏ trống = 0. */
  singleRoomCount?: number;
  /** Phụ thu phòng đơn NET / phòng / đêm theo tiền báo giá; null = ô giá không có hoặc không quy đổi được. */
  singleSupplementPerNight?: number | null;
  /** Tổng phụ thu phòng đơn của dòng do Sale nhập tay (tiền báo giá); null/bỏ trống = tự tính. */
  singleSupplementOverride?: number | null;
}

export interface EngineInput {
  quotation: EngineQuotation;
  items: EngineItem[];
  rules: EngineRule[];
  seasons: EngineSeason[];
  events: EngineEvent[];
  segment: EngineSegment | null;
  /** Sàn lãi gộp %, null = không có sàn. */
  marginFloorPct: number | null;
}

export type AdjustmentKind = 'SURCHARGE' | 'DISCOUNT' | 'FOC' | 'MARKUP';

/** Một dòng `quotation_item_adjustment`. */
export interface AdjustmentResult extends RuleDecision {
  ruleId: number;
  ruleCode: string;
  ruleName: string;
  kind: AdjustmentKind;
  source: 'SUPPLIER' | 'GENERAL';
  valueMode: 'PERCENT' | 'AMOUNT' | null;
  valueAmount: number | null;
  valueCurrency: string | null;
  focPaidQuantity: number | null;
  focFreeQuantity: number | null;
  serviceDates: string[];
  hitOccurrences: number;
  unitDelta: number | null;
  totalDelta: number | null;
  focQuantity: number | null;
}

export type WarningCode =
  | 'BELOW_MARGIN_FLOOR'
  | 'MARKUP_OUT_OF_SEGMENT_RANGE'
  | 'MIN_STAY_NOT_MET'
  | 'SALE_BELOW_COST'
  | 'RULE_CURRENCY_UNCONVERTIBLE'
  | 'NEGATIVE_COST_CLAMPED'
  | 'ITEM_WITHOUT_DATE'
  /** Chỉ `GET /pricing` sinh ra (so điều chỉnh đã lưu với quy tắc hiện tại). */
  | 'RULE_DRIFT';

export interface PricingWarning {
  code: WarningCode;
  message: string;
  itemId?: number;
  ruleId?: number;
  data?: Record<string, number | null>;
}

export interface ItemResult {
  itemId: number;
  /** false = dòng không qua quy tắc (không phải dịch vụ, hoặc chưa phân ngày). */
  evaluated: boolean;
  serviceDates: string[];
  supplierFocQuantity: number;
  costQuantity: number;
  /** SL tính bán sau khi áp tuỳ chọn FOC NCC của báo giá. */
  saleQuantity: number;
  /** E1-06: phụ thu phòng đơn NET và bán / phòng / đêm, và thành tiền (số phòng đơn × số đêm × đơn giá). */
  singleSupplementCost: number;
  singleSupplementPrice: number;
  singleSupplementCostTotal: number;
  singleSupplementTotal: number;
  focSource: 'PRICE' | 'RULE' | 'MANUAL' | 'NONE';
  adjustments: AdjustmentResult[];
  baseCostUnitPrice: number;
  costUnitPrice: number;
  /** null khi giá bán MANUAL. */
  markupPercent: number | null;
  markupSource: 'RULE' | 'QUOTATION' | 'MANUAL';
  markupRuleId: number | null;
  salePriceMode: Mode;
  unitPrice: number;
  costTotalAmount: number;
  totalAmount: number;
  warnings: PricingWarning[];
}

export interface PricingTotals {
  baseCostAmount: number;
  adjustmentAmount: number;
  totalCostAmount: number;
  totalAmount: number;
  grossMarginAmount: number;
  marginPct: number;
  pricePerPerson: number;
  costPerPerson: number;
}

export interface PricingResult {
  items: ItemResult[];
  totals: PricingTotals;
  warnings: PricingWarning[];
}
