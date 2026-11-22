import type { Executor } from '../../db/database.js';
import { BusinessRuleError, ForbiddenError, NotFoundError } from '../../shared/errors/index.js';
import { invalidPriceIds, programSourceId } from './quotation-program.js';
import type { QuotationItemsRepository } from './quotation-items.repository.js';
import type { QuotationsRepository } from './quotations.repository.js';
import { quotationDisplayRepository } from './quotation-display.repository.js';
import { quotationPricingContextRepository } from './quotation-pricing-context.repository.js';

export interface QuotationRepos {
  quotations: QuotationsRepository;
  items: QuotationItemsRepository;
}

type Header = NonNullable<Awaited<ReturnType<QuotationsRepository['findById']>>>;

const EDITABLE_STATUSES = new Set(['DRAFT', 'READY']);
export function assertProgramOwner(q: { tourCode?: string; createdBy?: number }, actorId: number) {
  if (programSourceId(q.tourCode) !== null && q.createdBy !== actorId)
    throw new ForbiddenError('Chỉ người tạo được sửa chương trình đoàn này.');
}

export async function requireQuotation(
  executor: Executor,
  repos: QuotationRepos,
  id: number,
): Promise<Header> {
  const q = await repos.quotations.findById(executor, id);
  if (!q || q.deletedAt) throw new NotFoundError('báo giá', id);
  return q;
}

/** Thông điệp rõ ràng trước khi DB chặn (trigger guard_quotation/guard_quote_child). */
export function assertEditable(q: Header): void {
  if (q.sentAt || !EDITABLE_STATUSES.has(q.status)) {
    throw new BusinessRuleError(
      `Báo giá ${q.quotationNumber} v${q.versionNumber} đang ở trạng thái ${q.status}: chỉ sửa được bản DRAFT/READY chưa gửi, hãy tạo phiên bản mới`,
    );
  }
}

export async function requireEditableQuotation(executor: Executor, repos: QuotationRepos, id: number) {
  const q = await requireQuotation(executor, repos, id);
  assertEditable(q);
  return q;
}

/** Header + dòng + phương án (tổng từ v_quotation_option_totals) + tổng theo ngày + bậc khách + điều khoản. */
export async function loadQuotationDetail(executor: Executor, repos: QuotationRepos, id: number) {
  const header = await requireQuotation(executor, repos, id);
  const [itinerary, display, adjustments] = await Promise.all([
    quotationDisplayRepository.itinerary(executor, id),
    quotationDisplayRepository.items(executor, id),
    quotationPricingContextRepository.adjustments(executor, id),
  ]);
  const [items, mapping, optionTotals, dailyTotals, paxTiers, terms] = await Promise.all([
    repos.items.listItems(executor, id),
    repos.items.listOptionItems(executor, id),
    repos.quotations.listOptionTotals(executor, id),
    repos.quotations.listDailyTotals(executor, id),
    repos.items.listPaxTiers(executor, id),
    repos.items.listTerms(executor, id),
  ]);
  return {
    ...header,
    sourceTourId: programSourceId(header.tourCode),
    invalidPriceItemIds: invalidPriceIds(header.startDate, display),
    unpricedItemIds: items
      .filter((i) => i.priceSource === 'REQUESTED' && i.sourceUnitPrice === null && !i.isApplied)
      .map((i) => i.id),
    itinerary,
    items: items.map((item) => ({
      ...item,
      ...display.find((d) => d.id === item.id),
      adjustmentCount: adjustments.filter((a) => a.quotationItemId === item.id).length,
      optionIds: mapping.filter((m) => m.quotationItemId === item.id).map((m) => m.quotationOptionId),
    })),
    options: optionTotals.map((o) => ({
      id: o.quotationOptionId!,
      code: o.code!,
      name: o.name!,
      isSelected: o.isSelected!,
      totalCostAmount: o.totalCostAmount ?? 0,
      totalAmount: o.totalAmount ?? 0,
      pricePerPerson: o.pricePerPerson ?? 0,
      itemIds: mapping
        .filter((m) => m.quotationOptionId === o.quotationOptionId)
        .map((m) => m.quotationItemId),
    })),
    dailyTotals: dailyTotals.map((d) => ({
      ...d,
      totalCostAmount: d.totalCostAmount ?? 0,
      totalAmount: d.totalAmount ?? 0,
    })),
    paxTiers,
    terms,
  };
}

export type QuotationDetail = Awaited<ReturnType<typeof loadQuotationDetail>>;
