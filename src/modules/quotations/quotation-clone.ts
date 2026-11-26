import type { Executor } from '../../db/database.js';
import { NotFoundError } from '../../shared/errors/index.js';
import { cloneQuotationTour } from './quotation-itinerary.repository.js';
import { quotationPricingContextRepository } from './quotation-pricing-context.repository.js';
import type { QuotationVersioningRepository } from './quotation-versioning.repository.js';
import type { QuotationInsert, QuotationsRepository } from './quotations.repository.js';

type Overrides = Pick<
  QuotationInsert,
  'quotationNumber' | 'versionNumber' | 'versionReason' | 'validUntil'
> & {
  /** Người tạo bản mới; bỏ trống = người thao tác (nhân bản). Phiên bản mới giữ người tạo của mã báo giá. */
  createdBy?: number;
  /** Bỏ trống = DB đặt ngày hôm nay (báo giá mới); phiên bản mới giữ mốc của bản gốc. */
  pricingDate?: string;
};

/**
 * Sao chép một báo giá sang bản DRAFT mới: header + lịch trình riêng (tour tách) + dòng + phương án +
 * nối dòng + điều khoản + bậc khách + điều chỉnh quy tắc giá (giữ nguyên số đã chốt, không tính lại).
 * Dùng chung cho "Tạo phiên bản mới" (cùng mã, version+1) và "Nhân bản" (mã mới, v1).
 */
export async function cloneQuotation(
  trx: Executor,
  deps: { quotations: QuotationsRepository; versioning: QuotationVersioningRepository },
  actorId: number,
  sourceId: number,
  overrides: Overrides,
): Promise<number> {
  const src = await deps.quotations.findRaw(trx, sourceId);
  if (!src) throw new NotFoundError('báo giá', sourceId);
  const isolated = await cloneQuotationTour(trx, src.tourId, actorId);
  const newId = await deps.quotations.insert(trx, {
    tourId: isolated.tourId,
    partnerAgentId: src.partnerAgentId,
    marketSegmentId: src.marketSegmentId,
    createdBy: actorId,
    startDate: src.startDate,
    endDate: src.endDate,
    payingGuestCount: src.payingGuestCount,
    focGuestCount: src.focGuestCount,
    currencyCode: src.currencyCode,
    exchangeRateBaseCurrency: src.exchangeRateBaseCurrency,
    exchangeRate: src.exchangeRate,
    markupPercent: src.markupPercent,
    isNoShopping: src.isNoShopping,
    supplierFocToCustomer: src.supplierFocToCustomer,
    singleRoomSupplement: src.singleRoomSupplement,
    status: 'DRAFT',
    ...overrides,
  });
  await deps.versioning.copyChildren(trx, sourceId, newId, isolated.mapping);
  await quotationPricingContextRepository.copyAdjustments(trx, sourceId, newId);
  return newId;
}

/** Hạn báo giá của bản nhân bản: giữ số ngày hiệu lực của bản gốc, tính từ hôm nay. */
export function duplicateValidUntil(source: { createdAt: Date | string; validUntil: string }, today: Date) {
  const created = new Date(source.createdAt);
  const createdDay = Date.UTC(created.getFullYear(), created.getMonth(), created.getDate());
  const span = Math.max(
    0,
    Math.round((Date.parse(`${source.validUntil}T00:00:00Z`) - createdDay) / 86400000),
  );
  const until = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) + span * 86400000);
  return until.toISOString().slice(0, 10);
}
