import { PRIVATE_STATUSES } from '../quotations/quotation-access.js';
import type { PricingRulesRepository } from './pricing-rules.repository.js';

type UsageRow = Awaited<ReturnType<PricingRulesRepository['listQuotationUsages']>>[number];

const INACTIVE_STATUSES = ['CANCELLED', 'ARCHIVED'];

/**
 * Chia báo giá dùng quy tắc thành: hiện hành (hiện chi tiết) · nháp của người khác (chỉ đếm, issue #110)
 * · đã huỷ / lưu trữ / phiên bản cũ đã bị thay (chỉ đếm — vẫn là lý do quy tắc không xoá được).
 * Bản hiện hành của mã báo giá: bản đã xác nhận mới nhất, chưa có thì bản đã gửi / đang xem xét mới nhất.
 */
export async function classifyUsages(rows: UsageRow[], canManage: (row: UsageRow) => Promise<boolean>) {
  const quotations = [];
  let hiddenDrafts = 0;
  let inactive = 0;
  for (const r of rows) {
    if (r.archivedAt || INACTIVE_STATUSES.includes(r.status)) {
      inactive++;
      continue;
    }
    if ((PRIVATE_STATUSES as readonly string[]).includes(r.status)) {
      if (!(await canManage(r))) {
        hiddenDrafts++;
        continue;
      }
    } else if (r.id !== r.currentVersionId) {
      inactive++;
      continue;
    }
    const { createdBy, archivedAt, currentVersionId, ...rest } = r;
    void createdBy;
    void archivedAt;
    void currentVersionId;
    quotations.push({
      ...rest,
      itemCount: Number(r.itemCount),
      totalDelta: r.totalDelta === null ? null : Number(r.totalDelta),
    });
  }
  return { quotations, hiddenDrafts, inactive };
}
