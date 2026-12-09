import type { PlanCandidate } from './planning.types.js';

/** Nhà hàng/menu đã có đủ mọi nhãn ăn uống CONFIRMED mà yêu cầu cần (cùng điều kiện với kiểm tra DIETARY). */
const servesAll = (c: PlanCandidate, dietary: string[]) => dietary.every((t) => c.tags.includes(t));

/**
 * Yêu cầu có nhu cầu ăn uống (chay/halal…): ở khu vực đã có ít nhất một nhà hàng đáp ứng đủ nhãn CONFIRMED,
 * chỉ đưa các nhà hàng đó cho mô hình. Bữa trưa/tối ở nhà hàng thiếu nhãn luôn bị kiểm tra cứng chặn, nên giữ
 * chúng trong danh sách chỉ khiến mô hình chọn sai. Khu vực chưa có nhà hàng nào đáp ứng thì giữ nguyên, để lỗi
 * DIETARY tiếp tục báo cho Sale (đổi nhà hàng hoặc duyệt nhãn).
 */
export function preferDietaryDining(candidates: PlanCandidate[], dietary: string[]): PlanCandidate[] {
  if (!dietary.length) return candidates;
  const served = new Set(
    candidates.filter((c) => c.kind === 'DINING' && servesAll(c, dietary)).map((c) => c.areaId),
  );
  return candidates.filter((c) => c.kind !== 'DINING' || !served.has(c.areaId) || servesAll(c, dietary));
}
