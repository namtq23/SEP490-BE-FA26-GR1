import type { PlanCandidate } from './planning.types.js';

/** Tổng số dòng ứng viên gửi mô hình (spec BE-AIT §9.2 bước 3: khoảng 120 dòng). */
export const CANDIDATE_LIMIT = 120;
const AREA_CAP = { ACCOMMODATION: 6, DINING: 8, ATTRACTION: 10 } as const;

/**
 * Cắt danh sách ứng viên đã xếp hạng: mỗi khu vực tối đa 6 khách sạn, 8 nhà hàng, 10 điểm tham quan.
 * Tuyến xe không thuộc khu vực nào và không bị cắt theo số lượng hay theo điểm thị trường: tuyến bị chê
 * vẫn có thể là đường duy nhất nối hai khu vực liên tiếp, thiếu nó thì nháp không qua được kiểm tra.
 * Rủi ro của tuyến vẫn hiện qua điểm thị trường. Phần còn lại của hạn mức chia cho các loại khác.
 */
export function limitPlanCandidates<T extends Pick<PlanCandidate, 'kind' | 'areaId'>>(
  ranked: T[],
  limit = CANDIDATE_LIMIT,
): T[] {
  const transport = ranked.filter((c) => c.kind === 'TRANSPORT');
  const counts = new Map<string, number>();
  const others = ranked
    .filter((c) => {
      if (c.kind === 'TRANSPORT') return false;
      const key = `${c.kind}:${c.areaId}`;
      const n = counts.get(key) ?? 0;
      counts.set(key, n + 1);
      return n < AREA_CAP[c.kind];
    })
    .slice(0, Math.max(0, limit - transport.length));
  const kept = new Set<T>([...others, ...transport]);
  // Giữ nguyên thứ tự xếp hạng để mã tham chiếu (H1, V3…) đánh số như trước.
  return ranked.filter((c) => kept.has(c));
}
