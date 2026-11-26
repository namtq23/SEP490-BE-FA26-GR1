import type { Executor } from '../../db/database.js';
import { BusinessRuleError } from '../../shared/errors/index.js';
import { loadQuotationDetail, type QuotationRepos } from './quotation-detail.js';
import { paxTierPriceSnapshot } from './quotation-pax-tier-snapshot.js';
import { quotationPaxTiers } from './quotation-pax-tiers.js';
import { singleSupplementState } from './quotation-single-supplement.js';

/**
 * Các bước "gửi báo giá" chạy trong transaction có sẵn: chặn dòng chờ giá / giá không hợp lệ,
 * chốt phụ thu phòng đơn và bảng giá bậc, rồi gọi send_quotation (lưu export_snapshot, khoá phiên bản).
 * Dùng chung cho "Đánh dấu đã gửi" và gửi email (UC-Q09).
 */
export async function sendQuotationInTx(trx: Executor, repos: QuotationRepos, id: number): Promise<void> {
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
