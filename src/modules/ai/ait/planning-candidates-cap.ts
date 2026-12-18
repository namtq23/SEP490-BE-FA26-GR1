import { nameKey, type PlanCandidate } from './planning.types.js';

/** Số ứng viên tối đa mỗi loại trong một tỉnh/thành (tuyến xe không thuộc tỉnh nào, tính riêng). */
const AREA_CAPS = { ACCOMMODATION: 6, DINING: 8, ATTRACTION: 10 } as const;
/** Tổng số ứng viên gửi mô hình. */
export const MAX_CANDIDATES = 120;
/** Số tuyến xe tối đa (mỗi tuyến một loại xe). */
export const MAX_ROUTES = 30;

/**
 * Cắt danh sách ứng viên trước khi gửi mô hình (đầu vào đã sắp theo ưu tiên).
 * Tuyến xe không có tỉnh (`areaId` null): mỗi tuyến chỉ giữ dòng đầu tiên, tức loại xe nhỏ nhất đủ chỗ
 * (repository sắp theo sức chứa), rồi đưa chặng nối hai tỉnh của yêu cầu lên trước. Trước đây mọi tuyến
 * dồn chung một nhóm 10 dòng, mỗi tuyến chiếm một dòng cho mỗi loại xe, nên chặng chuyển tỉnh
 * (vd Hạ Long – Ninh Bình) bị cắt và mô hình buộc chọn tuyến sai (WRONG_AREA).
 */
export function capCandidates(sorted: PlanCandidate[], areaNames: string[]): PlanCandidate[] {
  const keys = areaNames.map(nameKey).filter(Boolean);
  const touches = (end: string | null) => !!end && keys.some((k) => nameKey(end).includes(k));
  const transfer = (c: PlanCandidate) => (touches(c.origin) && touches(c.destination) ? 1 : 0);
  const seen = new Set<number>();
  const routes = sorted
    .filter((c) => c.kind === 'TRANSPORT' && !seen.has(c.id) && Boolean(seen.add(c.id)))
    .sort((a, b) => transfer(b) - transfer(a))
    .slice(0, MAX_ROUTES);
  const counts = new Map<string, number>();
  const others = sorted.filter((c) => {
    if (c.kind === 'TRANSPORT') return false;
    const key = `${c.kind}:${c.areaId}`;
    const n = counts.get(key) ?? 0;
    counts.set(key, n + 1);
    return n < AREA_CAPS[c.kind];
  });
  return [...others.slice(0, MAX_CANDIDATES - routes.length), ...routes];
}
