import { BusinessRuleError } from '../../shared/errors/index.js';

/**
 * UC-D09: visa không còn là dịch vụ Sale chọn khi tạo tour hay lập báo giá. Visa chỉ xử lý sau khi chốt:
 * khách chọn loại visa trong thông tin đoàn (UC-D02), nhân viên visa chọn dịch vụ visa (UC-D03).
 * Dữ liệu cũ (dòng visa trong tour / báo giá đã có) giữ nguyên để không vỡ lịch sử và bản đã gửi khách;
 * chỉ chặn thêm mới hoặc đổi sang visa.
 */
export const VISA_CATEGORY = 'VISA';

export const VISA_REMOVED_MESSAGE =
  'Visa không còn chọn khi tạo tour hay báo giá. Visa xử lý ở bước đoàn khách sau khi khách chốt báo giá.';

export const isVisa = (category: string | null | undefined) => category === VISA_CATEGORY;

/** Ném 422 nếu thao tác đưa visa vào tour / báo giá. */
export function rejectVisa(visa: boolean): void {
  if (visa) throw new BusinessRuleError(VISA_REMOVED_MESSAGE);
}
