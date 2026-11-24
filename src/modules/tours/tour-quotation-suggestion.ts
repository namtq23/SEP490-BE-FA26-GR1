import { GUIDE_SEATS } from '../quotations/pricing-engine/pax-tiers.js';
import { normalizeUnit } from './tour-quotation-unit.js';

/** Giá xe cùng tuyến đủ thông tin để gợi ý loại xe theo số chỗ. */
export interface VehicleChoiceRow {
  seats: number;
}

/** Loại xe gợi ý: số chỗ nhỏ nhất đủ chỗ và số chỗ cần (tổng khách + 1 HDV). */
export interface VehicleSuggestion {
  seats: number;
  neededSeats: number;
}

export interface QuantitySuggestion {
  /** null khi không gợi ý được (đơn vị lạ, chưa phân loại…) — seller tự nhập. */
  quantity: number | null;
  reason: string;
  vehicle: VehicleSuggestion | null;
}

export interface SuggestableItem {
  serviceCategory: string | null;
  unit: string | null;
}

const GUESTS_PER_ROOM = 2;
const GUESTS_PER_TABLE = 10;

/**
 * Gợi ý số lượng theo tổng khách (trả tiền + FOC) — cùng công thức bậc khách (pax-tiers):
 * phòng = ⌈người / 2⌉, suất ăn / vé / visa = số người, bàn = ⌈người / 10⌉,
 * xe = loại ghế nhỏ nhất đủ chỗ (người + 1 HDV) có giá cùng tuyến.
 */
export function suggestServiceQuantity(
  item: SuggestableItem,
  persons: number,
  vehicles: VehicleChoiceRow[] = [],
): QuantitySuggestion {
  const pax = Math.max(1, Math.floor(persons));
  const unit = normalizeUnit(item.unit ?? '');
  const none = (reason: string): QuantitySuggestion => ({ quantity: null, reason, vehicle: null });

  switch (item.serviceCategory) {
    case 'ACCOMMODATION':
      if (unit === 'ROOM')
        return {
          quantity: Math.ceil(pax / GUESTS_PER_ROOM),
          reason: `${pax} khách ÷ ${GUESTS_PER_ROOM}, làm tròn lên`,
          vehicle: null,
        };
      return none('Đơn vị không phải phòng — tự nhập');
    case 'DINING':
      if (unit === 'TABLE')
        return {
          quantity: Math.ceil(pax / GUESTS_PER_TABLE),
          reason: `${pax} khách ÷ ${GUESTS_PER_TABLE}/bàn, làm tròn lên`,
          vehicle: null,
        };
      return { quantity: pax, reason: '1 suất / khách', vehicle: null };
    case 'ATTRACTION':
      return { quantity: pax, reason: '1 / khách', vehicle: null };
    case 'VISA':
      // UC-D09: visa không vào báo giá; xử lý ở bước đoàn khách.
      return none('Visa xử lý ở bước đoàn khách — không đưa vào báo giá');
    case 'TRANSPORT': {
      const need = pax + GUIDE_SEATS;
      const best = vehicles.filter((v) => v.seats >= need).sort((a, b) => a.seats - b.seats)[0];
      if (!best)
        return { quantity: 1, reason: `Chưa có giá xe ≥ ${need} chỗ cùng tuyến — tự nhập`, vehicle: null };
      return {
        quantity: 1,
        reason: `xe ${best.seats} chỗ (cần ${need})`,
        vehicle: { seats: best.seats, neededSeats: need },
      };
    }
    default:
      return none('Chưa phân loại — tự nhập');
  }
}
