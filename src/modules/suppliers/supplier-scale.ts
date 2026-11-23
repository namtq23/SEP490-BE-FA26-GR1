import type { ScaleFacets } from './supplier-scale.repository.js';

/** Cột "Hạng / quy mô" của một NCC — FE định dạng thành chuỗi theo loại NCC. */
export interface SupplierScale {
  /** Khách sạn: hạng sao của khách sạn đầu tiên và tên hạng (Quản trị › Hạng sao) nếu khớp. */
  starRating: number | null;
  starTierName: string | null;
  /** Xe: số chỗ các loại xe đang có giá, tăng dần. */
  seatCapacities: number[];
  /** Nhà hàng: khoảng giá suất (NET) theo tiền tệ có nhiều dòng giá nhất. */
  mealPrice: { min: number; max: number; currencyCode: string } | null;
  /** Cảnh điểm: tên loại vé của các điểm còn hoạt động. */
  ticketTypes: string[];
  /** Visa: tên loại visa của các dịch vụ visa. */
  visaTypes: string[];
}

const emptyScale = (): SupplierScale => ({
  starRating: null,
  starTierName: null,
  seatCapacities: [],
  mealPrice: null,
  ticketTypes: [],
  visaTypes: [],
});

/** Gom kết quả truy vấn thành `SupplierScale` theo id NCC (mọi id đều có mục, kể cả rỗng). */
export function buildScales(supplierIds: number[], f: ScaleFacets): Map<number, SupplierScale> {
  const map = new Map(supplierIds.map((id) => [id, emptyScale()]));
  const at = (id: number) => map.get(Number(id));
  for (const h of f.hotels) {
    const s = at(h.supplierId);
    if (s && s.starRating === null && s.starTierName === null) {
      s.starRating = h.starRating;
      s.starTierName = h.starTierName;
    }
  }
  for (const r of f.seats) at(r.supplierId)?.seatCapacities.push(Number(r.seatCapacity));
  // Đã sắp theo số dòng giá giảm dần → dòng đầu mỗi NCC là tiền tệ chính.
  for (const m of f.meals) {
    const s = at(m.supplierId);
    if (s && !s.mealPrice && m.minPrice !== null && m.maxPrice !== null)
      s.mealPrice = { min: Number(m.minPrice), max: Number(m.maxPrice), currencyCode: m.currencyCode };
  }
  for (const t of f.tickets) at(t.supplierId)?.ticketTypes.push(t.name);
  for (const v of f.visas) at(v.supplierId)?.visaTypes.push(v.name);
  return map;
}
