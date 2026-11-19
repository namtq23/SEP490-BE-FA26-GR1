/**
 * Quy tắc mã nhân viên: `BBK-` + 4 chữ số tăng dần (BBK-0001, BBK-0002…). Không gắn bộ phận/vai trò
 * vì người mới có thể chưa có bộ phận và vai trò đổi được. Mã cũ (QT-ADMIN, SALE-01…) giữ nguyên.
 */
export const EMPLOYEE_CODE_PREFIX = 'BBK-';
const PATTERN = /^BBK-(\d+)$/;

/** Mã kế tiếp sau các mã hiện có; mã không theo quy tắc bị bỏ qua. */
export function nextEmployeeCodeFrom(codes: readonly string[]): string {
  const max = codes.reduce((acc, code) => {
    const n = PATTERN.exec(code)?.[1];
    return n ? Math.max(acc, Number(n)) : acc;
  }, 0);
  return `${EMPLOYEE_CODE_PREFIX}${String(max + 1).padStart(4, '0')}`;
}
