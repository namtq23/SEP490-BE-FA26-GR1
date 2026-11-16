/**
 * Đổi thứ tự / chèn ngày của tour mẫu. `order[i]` = số ngày CŨ đứng ở vị trí i+1 sau khi sắp xếp.
 * Ví dụ đổi chỗ ngày 2 và ngày 5 của tour 5 ngày: [1, 5, 3, 4, 2].
 */
export function isDayPermutation(order: number[], days: number) {
  if (order.length !== days) return false;
  const seen = new Set(order);
  return seen.size === days && order.every((n) => Number.isInteger(n) && n >= 1 && n <= days);
}

/**
 * Thứ tự sau khi chèn một ngày trống vào vị trí `at` của tour đang có `days` ngày: ngày trống mới
 * được tạo ở cuối (ngày days+1) rồi đưa lên vị trí `at`, các ngày từ `at` trở đi lùi xuống một.
 */
export function insertionOrder(days: number, at: number) {
  const before = Array.from({ length: at - 1 }, (_, i) => i + 1);
  const after = Array.from({ length: days - at + 1 }, (_, i) => at + i);
  return [...before, days + 1, ...after];
}

/** Thứ tự để xoá ngày `n`: đẩy ngày đó xuống cuối, các ngày sau dồn lên một (rồi bỏ ngày cuối). */
export function removalOrder(days: number, n: number) {
  const rest = Array.from({ length: days }, (_, i) => i + 1).filter((d) => d !== n);
  return [...rest, n];
}
