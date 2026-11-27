const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const isRealDate = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};

/**
 * Ngày trong câu hỏi dùng để lọc hiệu lực (spec BE-AQA §5). Model chỉ đoán năm theo hôm nay, nên khi câu hỏi
 * KHÔNG ghi năm mà phạm vi có ngày đi (báo giá / dòng báo giá), năm lấy theo chuyến đi: lần gần nhất của
 * ngày–tháng đó tính từ ngày đi. Vd báo giá đi 20/04/2027 hỏi "đêm 24/12" → 2027-12-24 (không phải 2026-12-24).
 * `hasYear` do ask.service kiểm trên câu người dùng gõ (không tin model). Ngày không hợp lệ → null; câu hỏi có
 * năm hoặc không có ngày đi → giữ ngày model trả.
 */
export function questionDate(
  date: string | null | undefined,
  hasYear: boolean | null | undefined,
  scopeDate: string | null,
): string | null {
  const m = date ? ISO_DATE.exec(date) : null;
  if (!m) return null;
  if (hasYear || !scopeDate) return date!;
  const anchor = ISO_DATE.exec(scopeDate);
  if (!anchor) return date!;
  const [month, day] = [Number(m[2]), Number(m[3])];
  for (let y = Number(anchor[1]); y <= Number(anchor[1]) + 4; y++) {
    const candidate = `${y}-${m[2]}-${m[3]}`;
    // 29/02 chỉ có ở năm nhuận: tìm năm nhuận kế tiếp.
    if (isRealDate(y, month, day) && candidate >= scopeDate) return candidate;
  }
  return date!;
}
