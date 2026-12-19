import { nameKey, type PlanCandidate, type PlanIssue } from './planning.types.js';

/** Tên tiếng Việt của nhãn ăn uống, dùng trong thông báo cho Sale (mã lạ thì giữ nguyên mã). */
export const DIETARY_LABEL: Record<string, string> = {
  VEGETARIAN_OK: 'ăn chay',
  VEGAN_OK: 'thuần chay',
  HALAL: 'halal',
  JAIN_OK: 'ăn chay Jain',
  NO_PORK: 'không thịt heo',
  NO_BEEF: 'không thịt bò',
};
export const dietaryLabel = (tag: string) => DIETARY_LABEL[tag] ?? tag;

/** Nhà hàng/menu đã có đủ mọi nhãn ăn uống CONFIRMED mà yêu cầu cần (cùng điều kiện với kiểm tra DIETARY). */
const servesAll = (c: PlanCandidate, dietary: string[]) => dietary.every((t) => c.tags.includes(t));

/**
 * Yêu cầu có nhu cầu ăn uống (chay/halal…): chỉ đưa cho mô hình các nhà hàng đã xác nhận đủ nhãn. Bữa trưa/tối ở
 * nhà hàng thiếu nhãn luôn bị kiểm tra cứng chặn, nên đưa chúng vào chỉ khiến nháp không tạo được lịch trình.
 * Khu vực không còn nhà hàng nào thì để trống bữa và báo trước cho Sale (dietaryNotices) — quyết định 13/12/2026.
 */
export function preferDietaryDining(candidates: PlanCandidate[], dietary: string[]): PlanCandidate[] {
  if (!dietary.length) return candidates;
  return candidates.filter((c) => c.kind !== 'DINING' || servesAll(c, dietary));
}

/** Khu vực của chuyến không có nhà hàng nào phục vụ đủ chế độ ăn → cảnh báo nói rõ tỉnh và chế độ ăn. */
export function dietaryNotices(
  areas: { id: number; name: string }[],
  candidates: PlanCandidate[],
  dietary: string[],
): PlanIssue[] {
  if (!dietary.length) return [];
  const label = dietary.map(dietaryLabel).join(', ');
  return areas
    .filter((a) => !candidates.some((c) => c.kind === 'DINING' && c.areaId === a.id && servesAll(c, dietary)))
    .map((a) => ({
      code: 'DIETARY_UNAVAILABLE',
      message: `${a.name}: chưa có nhà hàng nào được xác nhận phục vụ ${label}, nên nháp để trống bữa trưa/tối ở đây. Sale chọn nhà hàng sau khi tạo lịch trình, hoặc duyệt nhãn ${label} cho nhà hàng rồi dựng lại.`,
    }));
}

/**
 * Yêu cầu nhập tay không có trường ăn kiêng: lấy từ ghi chú khi ghi rõ ("3 khách ăn chay", "halal"…).
 * Chỉ dùng khi extraction chưa có ăn kiêng, để không đè lên kết quả đọc email.
 */
export function dietaryFromText(text: string | null | undefined): string[] {
  const key = nameKey(text ?? '');
  const tags: string[] = [];
  if (/\b(thuan chay|vegan)\b/.test(key)) tags.push('VEGAN_OK');
  else if (/\b(an chay|vegetarian)\b/.test(key) && !/khong an chay/.test(key)) tags.push('VEGETARIAN_OK');
  if (/\bhalal\b/.test(key)) tags.push('HALAL');
  return tags;
}
