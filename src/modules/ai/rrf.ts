/** Hằng số k của Reciprocal Rank Fusion (spec BE-AIR §5.4). */
export const RRF_K = 60;

/**
 * Gộp nhiều danh sách đã xếp hạng: mỗi phần tử được cộng 1 / (k + hạng) ở mỗi danh sách chứa nó
 * (hạng bắt đầu từ 1). Không cần chuẩn hoá hai loại điểm khác thang (cosine, ts_rank).
 */
export function rrf<T extends { id: number }>(lists: T[][], k = RRF_K): { item: T; score: number }[] {
  const acc = new Map<number, { item: T; score: number }>();
  for (const list of lists) {
    list.forEach((item, idx) => {
      const cur = acc.get(item.id);
      const add = 1 / (k + idx + 1);
      if (cur) cur.score += add;
      else acc.set(item.id, { item, score: add });
    });
  }
  return [...acc.values()].sort((a, b) => b.score - a.score || a.item.id - b.item.id);
}
