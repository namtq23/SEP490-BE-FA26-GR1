import type { Executor } from '../../db/database.js';
import {
  computePaxTiers,
  DEFAULT_PAX_TIERS,
  type EngineQuotation,
  type VehicleOptions,
} from './pricing-engine/index.js';
import { deriveConversionRate, round } from './quotation-pricing.js';
import { quotationPricingContextRepository as ctxRepo } from './quotation-pricing-context.repository.js';
import { quotationItemsRepository } from './quotation-items.repository.js';
import { loadPricing } from './quotation-pricing-input.js';

type ChoiceRow = Awaited<ReturnType<typeof ctxRepo.vehicleChoices>>[number];

/** Giá xe cùng tuyến theo dòng, giá vốn gốc quy về tiền báo giá (bỏ giá không quy đổi được). */
export function vehicleOptions(rows: ChoiceRow[], q: EngineQuotation): Map<number, VehicleOptions> {
  const map = new Map<number, VehicleOptions>();
  for (const r of rows) {
    const rate = deriveConversionRate(r.currencyCode, q);
    const v = map.get(r.itemId) ?? { currentSeats: r.currentSeats, choices: [] };
    if (rate !== null && r.netPrice !== null)
      v.choices.push({
        priceId: r.priceId,
        seats: r.seats,
        baseCost: round(Number(r.netPrice) * rate, 6),
        focPolicy:
          r.focPaidQuantity && r.focFreeQuantity
            ? { paid: r.focPaidQuantity, free: r.focFreeQuantity }
            : null,
      });
    map.set(r.itemId, v);
  }
  return map;
}

/**
 * Giá theo bậc số khách của báo giá (không ghi DB). Bậc lấy từ `quotation_pax_tier`, chưa đặt thì
 * dùng bậc mặc định 10–14 / 15–19 / 20–24 / 25–29. Mỗi phương án một cột; chưa có phương án thì một cột.
 */
export async function quotationPaxTiers(db: Executor, quotationId: number) {
  const loaded = await loadPricing(db, quotationId);
  const [stored, options, membership, vehicles] = await Promise.all([
    quotationItemsRepository.listPaxTiers(db, quotationId),
    quotationItemsRepository.listOptions(db, quotationId),
    quotationItemsRepository.listOptionItems(db, quotationId),
    ctxRepo.vehicleChoices(db, quotationId),
  ]);
  const tiers = stored.length
    ? stored.map((t) => ({ min: t.minPayingGuests, max: t.maxPayingGuests }))
    : DEFAULT_PAX_TIERS;
  const rows = computePaxTiers(loaded.input, {
    tiers,
    options: options.length
      ? options.map((o) => ({
          code: o.code,
          itemIds: membership.filter((m) => m.quotationOptionId === o.id).map((m) => m.quotationItemId),
        }))
      : [{ code: 'A', itemIds: null }],
    applied: new Set(loaded.items.filter((i) => i.isApplied).map((i) => i.id)),
    vehicles: vehicleOptions(vehicles, loaded.input.quotation),
  });
  return {
    quotationId,
    currencyCode: loaded.header.currencyCode,
    usingDefaultTiers: stored.length === 0,
    marginFloorPct: loaded.input.marginFloorPct,
    options: options.length
      ? options.map((o) => ({ code: o.code, name: o.name, isSelected: o.isSelected }))
      : [{ code: 'A', name: 'Báo giá', isSelected: true }],
    tiers: rows,
  };
}
