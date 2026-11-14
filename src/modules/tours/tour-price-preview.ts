/** Trạng thái giá của một dịch vụ khi tạo báo giá từ tour mẫu (khớp đúng logic tạo báo giá). */
export type PreviewStatus = 'PRICED' | 'NO_LINK' | 'NO_PRICE' | 'MULTIPLE' | 'INCOMPLETE';

export interface PriceRow {
  id: number | null;
  netPrice: string | number | null;
  currencyCode: string | null;
  pricingUnit: string | null;
  supplierName: string | null;
}

/**
 * - NO_LINK: dịch vụ chưa liên kết NCC → luôn chờ nhập giá tay.
 * - NO_PRICE: có liên kết nhưng không có giá hiệu lực ngày đó / phân khúc đó.
 * - MULTIPLE: nhiều giá cùng khớp → seller phải chọn, hệ thống không đoán.
 * - INCOMPLETE: đúng 1 giá nhưng thiếu giá net / tiền tệ / đơn vị → chưa dùng được.
 * - PRICED: tự áp giá khi tạo báo giá.
 */
export function classifyPreview(linked: boolean, rows: PriceRow[]) {
  if (!linked) return { status: 'NO_LINK' as const, price: null };
  if (rows.length === 0) return { status: 'NO_PRICE' as const, price: null };
  if (rows.length > 1) return { status: 'MULTIPLE' as const, price: null };
  const row = rows[0]!;
  if (row.id === null || row.netPrice === null || !row.currencyCode || !row.pricingUnit)
    return { status: 'INCOMPLETE' as const, price: null };
  return {
    status: 'PRICED' as const,
    price: {
      id: row.id,
      netPrice: Number(row.netPrice),
      currencyCode: row.currencyCode,
      pricingUnit: row.pricingUnit,
      supplierName: row.supplierName,
    },
  };
}
