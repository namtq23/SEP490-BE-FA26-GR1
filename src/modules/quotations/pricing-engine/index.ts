/** Engine áp quy tắc giá cho báo giá — hàm thuần (docs/specs/spec-be-rul/SPEC.md §6). */
export { priceQuotation, quotationWarnings, totalsOf } from './price-quotation.js';
export { focQuantityOf, priceItem } from './price-item.js';
export { serviceDatesOf } from './calendar.js';
export { singleSupplementPerPax } from './single-supplement.js';
export type { SupplementItem } from './single-supplement.js';
export { computePaxTiers, DEFAULT_PAX_TIERS, FOC_PER_PAYING, GUIDE_SEATS } from './pax-tiers.js';
export type { TierNote, TierOption, TierRow, VehicleChoice, VehicleOptions } from './pax-tiers.js';
export type * from './types.js';
