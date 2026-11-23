import { priceQuotation, totalsOf } from './price-quotation.js';
import type { EngineInput, EngineItem } from './types.js';

/**
 * Bậc số khách (CAP-23, port từ FE `utils/pax-tiers.ts`). Mỗi bậc tính tại số khách trả tiền THẤP
 * NHẤT của bậc, chạy lại engine quy tắc với cỡ đoàn của bậc (quy tắc cỡ đoàn, FOC đổi theo bậc):
 *  - FOC đoàn 1 / 15 khách trả tiền;
 *  - khách sạn: ⌈tổng người / 2⌉ phòng đôi, FOC NCC tính lại;
 *  - dịch vụ theo người: co giãn theo số người (giữ kiểu "= tổng người" / "= khách trả tiền");
 *  - xe: giữ số chuyến, đổi sang loại ghế nhỏ nhất đủ chỗ (tổng người + 1 HDV) cùng tuyến nếu có giá.
 * Giá bán nhập tay theo đơn vị được giữ, trừ xe bị đổi loại.
 */
export const DEFAULT_PAX_TIERS = [
  { min: 10, max: 14 },
  { min: 15, max: 19 },
  { min: 20, max: 24 },
  { min: 25, max: 29 },
];
export const FOC_PER_PAYING = 15;
export const GUIDE_SEATS = 1;
const STANDARD_SEATS = [4, 7, 16, 29, 45];

export interface VehicleChoice {
  priceId: number;
  seats: number;
  /** Giá vốn gốc đã quy về tiền báo giá. */
  baseCost: number;
  focPolicy: { paid: number; free: number } | null;
}
export interface VehicleOptions {
  currentSeats: number;
  choices: VehicleChoice[];
}

export interface TierNote {
  code: 'VEHICLE_RESIZED' | 'VEHICLE_OVER_CAPACITY' | 'VEHICLE_NO_SMALLER';
  itemId: number;
  dayNumber: number | null;
  tone: 'info' | 'warning';
  message: string;
}

export interface TierOption {
  code: string;
  /** Rỗng khi báo giá chưa có phương án: mọi dòng đang áp dụng. */
  itemIds: number[] | null;
}

export interface TierRow {
  min: number;
  max: number;
  paying: number;
  foc: number;
  cells: {
    code: string;
    pricePerPerson: number;
    marginPct: number;
    totalAmount: number;
    belowFloor: boolean;
  }[];
  notes: TierNote[];
}

const focFor = (paying: number) => Math.floor(paying / FOC_PER_PAYING);

function resizeVehicle(item: EngineItem, need: number, v: VehicleOptions | undefined) {
  if (!v) return { item };
  const best = v.choices.filter((c) => c.seats >= need).sort((a, b) => a.seats - b.seats)[0];
  const seats = v.currentSeats;
  if (!best) {
    if (seats >= need) return { item };
    return {
      item,
      note: {
        code: 'VEHICLE_OVER_CAPACITY' as const,
        tone: 'warning' as const,
        message: `cần xe ≥ ${need} chỗ, Kho giá chưa có giá tuyến này — giữ xe ${seats} chỗ`,
      },
    };
  }
  if (best.seats === seats) {
    const smallest = STANDARD_SEATS.find((s) => s >= need);
    if (smallest && smallest < seats)
      return {
        item,
        note: {
          code: 'VEHICLE_NO_SMALLER' as const,
          tone: 'info' as const,
          message: `chưa có giá xe ${smallest} chỗ cùng tuyến — giữ xe ${seats} chỗ`,
        },
      };
    return { item };
  }
  return {
    item: {
      ...item,
      baseCostUnitPrice: best.baseCost,
      priceFocPolicy: best.focPolicy,
      // Xe đổi loại → giá bán theo quy tắc của xe mới.
      salePriceMode: 'AUTO' as const,
    },
    note: {
      code: 'VEHICLE_RESIZED' as const,
      tone: 'info' as const,
      message: `xe ${seats} → ${best.seats} chỗ`,
    },
  };
}

/** Đầu vào engine của một bậc: header theo bậc, dòng tính lại số lượng. */
export function tierInput(
  input: EngineInput,
  paying: number,
  vehicles: Map<number, VehicleOptions>,
): { input: EngineInput; notes: TierNote[] } {
  const q = input.quotation;
  const foc = focFor(paying);
  const persons = paying + foc;
  const before = q.payingGuestCount + q.focGuestCount;
  const scale = (n: number) =>
    n === before
      ? persons
      : n === q.payingGuestCount
        ? paying
        : Math.max(1, Math.round((n * persons) / Math.max(1, before)));
  const notes: TierNote[] = [];
  const items = input.items.map((item): EngineItem => {
    if (item.itemType !== 'SERVICE') return item;
    if (item.serviceCategory === 'ACCOMMODATION') {
      const rooms = Math.ceil(persons / 2);
      return { ...item, quantity: rooms, saleQuantity: rooms, focMode: 'AUTO' };
    }
    if (item.serviceCategory === 'TRANSPORT') {
      const r = resizeVehicle(item, persons + GUIDE_SEATS, vehicles.get(item.id));
      if (r.note) notes.push({ ...r.note, itemId: item.id, dayNumber: item.dayNumber });
      return r.item;
    }
    return {
      ...item,
      quantity: scale(item.quantity),
      saleQuantity: scale(item.saleQuantity),
      focMode: 'AUTO',
    };
  });
  return {
    input: { ...input, quotation: { ...q, payingGuestCount: paying, focGuestCount: foc }, items },
    notes,
  };
}

/** Bảng bậc × phương án → giá bán/khách, lãi gộp, cờ dưới sàn (hàm thuần). */
export function computePaxTiers(
  input: EngineInput,
  args: {
    tiers: { min: number; max: number }[];
    options: TierOption[];
    applied: Set<number>;
    vehicles: Map<number, VehicleOptions>;
  },
): TierRow[] {
  const floor = input.marginFloorPct;
  return args.tiers.map((tier) => {
    const t = tierInput(input, tier.min, args.vehicles);
    const result = priceQuotation(t.input);
    const cells = args.options.map((o) => {
      const lines = result.items.filter(
        (r) => args.applied.has(r.itemId) && (o.itemIds === null || o.itemIds.includes(r.itemId)),
      );
      const totals = totalsOf(lines, tier.min);
      return {
        code: o.code,
        pricePerPerson: totals.pricePerPerson,
        marginPct: totals.marginPct,
        totalAmount: totals.totalAmount,
        belowFloor: floor !== null && totals.totalAmount > 0 && totals.marginPct < floor,
      };
    });
    return {
      min: tier.min,
      max: tier.max,
      paying: tier.min,
      foc: t.input.quotation.focGuestCount,
      cells,
      notes: t.notes,
    };
  });
}
