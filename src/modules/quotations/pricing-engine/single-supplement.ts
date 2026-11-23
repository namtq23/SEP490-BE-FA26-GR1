/**
 * Phụ thu phòng đơn tự tính (UC-Q05): Σ phụ thu phòng đơn các đêm của khách sạn trong phương án
 * × (1 + markup báo giá). Hàm thuần — không phụ thuộc DB.
 */
export interface SupplementItem {
  id: number;
  serviceCategory: string | null;
  /** Dòng đang được cộng vào tổng (đã áp, không bị gỡ). */
  included: boolean;
  /** Số đêm của dòng khách sạn ("số lần"). */
  occurrenceCount: number;
  /** Phụ thu phòng đơn/đêm theo tiền báo giá; null = ô giá không có phụ thu hoặc không quy đổi được. */
  perNight: number | null;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** `memberIds` null = mọi dòng (báo giá chưa có phương án). */
export function singleSupplementPerPax(
  items: SupplementItem[],
  memberIds: ReadonlySet<number> | null,
  markupPercent: number | null,
): number {
  const perNightTotal = items
    .filter(
      (i) =>
        i.serviceCategory === 'ACCOMMODATION' &&
        i.included &&
        i.perNight !== null &&
        (memberIds === null || memberIds.has(i.id)),
    )
    .reduce((sum, i) => sum + (i.perNight ?? 0) * Math.max(1, i.occurrenceCount), 0);
  return round2(perNightTotal * (1 + (markupPercent ?? 0) / 100));
}
