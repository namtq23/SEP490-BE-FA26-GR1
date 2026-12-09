import type { Executor } from '../../db/database.js';
import type { AuthUser } from '../../shared/auth-user.js';
import { BusinessRuleError } from '../../shared/errors/index.js';
import { Permission } from '../../shared/permissions.js';
import { quotationApprovalRepository as approvals } from './quotation-approval.repository.js';
import { loadQuotationDetail, type QuotationRepos } from './quotation-detail.js';
import { paxTierPriceSnapshot } from './quotation-pax-tier-snapshot.js';
import { quotationPaxTiers } from './quotation-pax-tiers.js';
import { singleSupplementState } from './quotation-single-supplement.js';

export interface Sender {
  id: number;
  /** Có quyền `quotation.send_direct`: gửi khách không cần Trưởng BP Thị trường duyệt. */
  canSendDirect: boolean;
}

export const senderOf = (user: AuthUser): Sender => ({
  id: user.id,
  canSendDirect: user.permissions.has(Permission.QuotationSendDirect),
});

export const APPROVAL_REQUIRED_MESSAGE =
  'Báo giá cần Trưởng BP Thị trường duyệt trước khi gửi khách. Hãy gửi duyệt.';

/**
 * Chặn gửi khi người gửi không có quyền gửi thẳng và báo giá chưa được duyệt. Người có quyền gửi thẳng
 * mà báo giá đang chờ duyệt → tự rút yêu cầu duyệt (ghi WITHDRAW) rồi gửi.
 */
async function assertMaySend(trx: Executor, id: number, sender: Sender): Promise<void> {
  const q = await approvals.lock(trx, id);
  if (!q) return; // requireQuotation của bên gọi đã báo 404
  if (!sender.canSendDirect) {
    if (q.approvalStatus !== 'APPROVED') throw new BusinessRuleError(APPROVAL_REQUIRED_MESSAGE);
    return;
  }
  if (q.approvalStatus === 'PENDING') {
    await approvals.setStatus(trx, id, 'NONE');
    await approvals.log(trx, id, 'WITHDRAW', sender.id, 'Gửi thẳng cho khách');
  }
}

/**
 * Các bước "gửi báo giá" chạy trong transaction có sẵn: kiểm quyền gửi thẳng / đã duyệt, chặn dòng chờ giá /
 * giá không hợp lệ, chốt phụ thu phòng đơn và bảng giá bậc, rồi gọi send_quotation (lưu export_snapshot,
 * khoá phiên bản). Dùng chung cho "Đánh dấu đã gửi" và gửi email (UC-Q09).
 */
export async function sendQuotationInTx(
  trx: Executor,
  repos: QuotationRepos,
  id: number,
  sender: Sender,
): Promise<void> {
  await assertMaySend(trx, id, sender);
  await approvals.markSending(trx);
  const rows = await repos.items.listItems(trx, id);
  if (rows.some((i) => i.priceSource === 'REQUESTED' && i.sourceUnitPrice === null && !i.isApplied))
    throw new BusinessRuleError('Còn dịch vụ chờ giá. Nhập/chọn giá hoặc xoá dịch vụ trước khi gửi.');
  const review = await loadQuotationDetail(trx, repos, id);
  if (review.invalidPriceItemIds.length)
    throw new BusinessRuleError(
      'Có giá không phù hợp với ngày dùng, phân khúc, đơn vị hoặc dịch vụ. Chọn lại giá trước khi gửi.',
    );
  // E1-06: tổng phụ thu phòng đơn các dòng lưu trú (đã cộng vào tổng) được chốt lúc gửi để bản chụp, bản in
  // và email hiện đúng số. Không còn nhập tay cấp báo giá: luôn ghi đè số cũ (0 → null).
  const supplement = await singleSupplementState(trx, repos, id);
  await repos.quotations.update(trx, id, {
    singleRoomSupplement: supplement.auto > 0 ? supplement.auto : null,
  });
  // UC-Q02: chốt bảng giá bậc ngay lúc gửi; báo giá đã gửi đọc lại từ export_snapshot.
  const tierPrices = paxTierPriceSnapshot(await quotationPaxTiers(trx, id));
  await repos.quotations.send(trx, id, tierPrices);
}
