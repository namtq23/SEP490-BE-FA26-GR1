/**
 * BE-AIT-11 (§9.2): khung ngày COMPOSE theo thứ tự khu vực trong yêu cầu, chia **đêm** tỉ lệ với số
 * "ngày mẫu" trung bình của khu vực trong thư viện (khu vực chưa có tour mẫu tính 1). Mỗi khu vực được giữ
 * có ít nhất 1 đêm; dư thì chia theo phần dư lớn nhất, hoà thì khu vực đứng trước được trước.
 * Ngày d (< số ngày) ở và nghỉ đêm tại khu vực của đêm d; ngày cuối ở khu vực của đêm cuối (ngày kết thúc).
 * Ít đêm hơn số khu vực → giữ các khu vực đầu, trả `dropped` để Sale xác nhận.
 */
export function composeFrame(areaIds: number[], daysPerArea: Map<number, number>, durationDays: number) {
  const nights = Math.max(0, durationDays - 1);
  const kept = areaIds.slice(0, Math.max(1, nights));
  const dropped = areaIds.slice(kept.length);
  if (!kept.length || durationDays < 1) return { dayAreas: [] as number[], dropped };
  if (!nights) return { dayAreas: [kept[0]!], dropped };
  const weights = kept.map((a) => Math.max(daysPerArea.get(a) ?? 1, 0.01));
  const total = weights.reduce((s, w) => s + w, 0);
  const extra = nights - kept.length;
  const exact = weights.map((w) => (w / total) * extra);
  const alloc = exact.map((x) => 1 + Math.floor(x));
  let left = nights - alloc.reduce((s, n) => s + n, 0);
  const order = exact
    .map((x, i) => ({ i, rem: x - Math.floor(x) }))
    .sort((a, b) => b.rem - a.rem || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    alloc[i]!++;
    left--;
  }
  const nightAreas = kept.flatMap((a, i) => Array<number>(alloc[i]!).fill(a));
  return { dayAreas: [...nightAreas, nightAreas.at(-1)!], dropped };
}

/** Các đoạn ngày liên tiếp cùng khu vực (để truy hồi ngày mẫu theo từng "chỗ trống"). */
export function frameSlots(dayAreas: number[]) {
  const slots: { areaId: number; days: number[] }[] = [];
  dayAreas.forEach((areaId, i) => {
    const last = slots.at(-1);
    if (last && last.areaId === areaId) last.days.push(i + 1);
    else slots.push({ areaId, days: [i + 1] });
  });
  return slots;
}
