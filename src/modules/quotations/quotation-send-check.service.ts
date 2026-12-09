import type { Executor } from '../../db/database.js';
import type { PricingWarning } from './pricing-engine/index.js';
import { loadQuotationDetail, type QuotationDetail, type QuotationRepos } from './quotation-detail.js';
import type { QuotationPricingService } from './quotation-pricing.service.js';
import { quotationSendCheckRepository } from './quotation-send-check.repository.js';

/**
 * UC-Q03 "Kiểm tra trước khi gửi": liệt kê MỌI lý do `POST /send` sẽ chặn (thay vì gặp từng 422 một),
 * kèm cảnh báo không chặn và các mục đạt. Chỉ đọc. `send_quotation` vẫn là chốt cuối khi gửi thật,
 * nên mỗi mục chặn ở đây phải khớp một nhánh kiểm tra của `quotations.service.send` / `validate_quotation`.
 */
export interface SendCheckIssue {
  code: string;
  message: string;
  itemId?: number;
  itemName?: string;
  dayNumber?: number | null;
  data?: Record<string, number | null>;
}

export interface SendCheckResult {
  quotationId: number;
  canSend: boolean;
  blockers: SendCheckIssue[];
  warnings: SendCheckIssue[];
  passes: { code: string; message: string }[];
}

const SENDABLE_STATUSES = new Set(['DRAFT', 'READY']);
const money = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 2 });

type Item = QuotationDetail['items'][number];
const itemRef = (item: Item) => ({ itemId: item.id, itemName: item.name, dayNumber: item.dayNumber ?? null });

/** Dòng được cộng vào tổng — khớp `v_active_quotation_items` (đang áp + thuộc phương án đang chọn nếu có). */
export function activeItems(detail: QuotationDetail): Item[] {
  const selected = detail.options.filter((o) => o.isSelected);
  return detail.items.filter(
    (i) => i.isApplied && (detail.options.length === 0 || selected.some((o) => i.optionIds.includes(o.id))),
  );
}

/** Các đêm (ngày 1 … ngày cuối − 1) không có dòng lưu trú nào đang tính phủ tới (số lần = số đêm). */
export function nightsWithoutHotel(detail: QuotationDetail, active: Item[]): number[] {
  const lastDay = Math.max(0, ...detail.itinerary.map((d) => d.dayNumber));
  const covered = new Set<number>();
  for (const i of active)
    if (i.serviceCategory === 'ACCOMMODATION' && i.dayNumber)
      for (let n = 0; n < Math.max(i.occurrenceCount, 1); n++) covered.add(i.dayNumber + n);
  const nights: number[] = [];
  for (let day = 1; day < lastDay; day++) if (!covered.has(day)) nights.push(day);
  return nights;
}

export function buildSendCheck(
  detail: QuotationDetail,
  pricingWarnings: PricingWarning[],
  restrictedItemIds: number[],
): SendCheckResult {
  const blockers: SendCheckIssue[] = [];
  const warnings: SendCheckIssue[] = [];
  const passes: SendCheckResult['passes'] = [];
  const byId = new Map(detail.items.map((i) => [i.id, i]));
  const perItem = (ids: number[], code: string, message: string) => {
    for (const id of ids) {
      const item = byId.get(id);
      blockers.push({ code, message, ...(item ? itemRef(item) : { itemId: id }) });
    }
  };

  if (detail.archivedAt) blockers.push({ code: 'NOT_SENDABLE', message: 'Báo giá đã lưu trữ' });
  else if (detail.sentAt) blockers.push({ code: 'NOT_SENDABLE', message: 'Báo giá đã gửi' });
  else if (!SENDABLE_STATUSES.has(detail.status))
    blockers.push({ code: 'NOT_SENDABLE', message: `Chỉ gửi được bản DRAFT/READY (đang ${detail.status})` });
  if (blockers.length) return { quotationId: detail.id, canSend: false, blockers, warnings, passes };

  const active = activeItems(detail);
  const selected = detail.options.filter((o) => o.isSelected);

  perItem(detail.unpricedItemIds, 'UNPRICED_ITEM', 'Dịch vụ chờ giá NCC: nhập/chọn giá hoặc xoá dòng');
  perItem(
    detail.invalidPriceItemIds,
    'INVALID_PRICE',
    'Giá không khớp ngày dùng, phân khúc, đơn vị hoặc dịch vụ: chọn lại giá',
  );
  if (detail.options.length > 0 && selected.length !== 1)
    blockers.push({ code: 'OPTION_NOT_SELECTED', message: 'Phải chọn đúng một phương án' });
  if (active.length === 0)
    blockers.push({ code: 'NO_ACTIVE_ITEMS', message: 'Báo giá chưa có dòng nào được áp dụng' });
  perItem(
    active
      .filter((i) => i.sourceUnitPrice === null || i.sourceCurrencyCode === null || i.conversionRate === null)
      .map((i) => i.id),
    'MISSING_SOURCE_PRICE',
    'Thiếu giá nguồn hoặc tỷ giá quy đổi',
  );
  const gap = Number(detail.totalCostAmount) - Number(detail.totalAmount);
  if (gap > 0)
    blockers.push({
      code: 'SALE_BELOW_COST',
      message: `Tổng bán thấp hơn tổng vốn ${money(gap)} ${detail.currencyCode}`,
      data: { gap: Math.round(gap * 100) / 100 },
    });
  perItem(restrictedItemIds, 'PARTNER_RESTRICTED_RESTAURANT', 'Đối tác không nhận nhà hàng này');

  for (const w of pricingWarnings) {
    const item = w.itemId ? byId.get(w.itemId) : undefined;
    warnings.push({
      code: w.code,
      message: w.message,
      ...(item && itemRef(item)),
      ...(w.data && { data: w.data }),
    });
  }
  // Khách sạn đang chờ giá vẫn tính là đêm đã có chỗ ở (lỗi chờ giá đã nằm ở mục chặn).
  const lodging = [...active, ...detail.items.filter((i) => detail.unpricedItemIds.includes(i.id))];
  if (lodging.length > 0)
    for (const day of nightsWithoutHotel(detail, lodging))
      warnings.push({
        code: 'NIGHT_WITHOUT_HOTEL',
        message: `Đêm ngày ${day} chưa có khách sạn`,
        dayNumber: day,
      });

  const has = (code: string) =>
    blockers.some((b) => b.code === code) || warnings.some((w) => w.code === code);
  if (!has('UNPRICED_ITEM') && !has('MISSING_SOURCE_PRICE') && active.length > 0)
    passes.push({ code: 'ALL_PRICED', message: 'Mọi dịch vụ đã có giá' });
  if (!has('INVALID_PRICE') && active.length > 0)
    passes.push({ code: 'PRICES_MATCH', message: 'Giá khớp ngày dùng và phân khúc' });
  if (detail.options.length > 0 && selected.length === 1)
    passes.push({
      code: 'OPTION_SELECTED',
      message: `Có ${detail.options.length} phương án, đang chọn ${selected[0]!.code}`,
    });
  if (gap <= 0 && !has('BELOW_MARGIN_FLOOR') && active.length > 0)
    passes.push({ code: 'MARGIN_OK', message: 'Lãi gộp đạt sàn' });

  return { quotationId: detail.id, canSend: blockers.length === 0, blockers, warnings, passes };
}

export interface SendCheckServiceDeps extends QuotationRepos {
  db: Executor;
  pricing: Pick<QuotationPricingService, 'get'>;
  restrictedItemIds?: (db: Executor, quotationId: number) => Promise<number[]>;
}

const APPROVAL_MESSAGES: Record<string, string> = {
  NONE: 'Cần Trưởng BP Thị trường duyệt trước khi gửi khách: bấm "Gửi duyệt"',
  REJECTED: 'Trưởng BP Thị trường đã trả về báo giá: sửa theo góp ý rồi gửi duyệt lại',
  PENDING: 'Báo giá đang chờ Trưởng BP Thị trường duyệt',
};

/**
 * Người xem không có quyền gửi thẳng (`quotation.send_direct`) và báo giá chưa duyệt → thêm mục chặn
 * APPROVAL_REQUIRED (khớp `assertMaySend` ở quotation-send.ts).
 */
export function withApprovalBlocker(result: SendCheckResult, approvalStatus: string, canSendDirect: boolean) {
  if (canSendDirect || approvalStatus === 'APPROVED') return result;
  if (result.blockers.some((b) => b.code === 'NOT_SENDABLE')) return result;
  const blocker = {
    code: 'APPROVAL_REQUIRED',
    message: APPROVAL_MESSAGES[approvalStatus] ?? APPROVAL_MESSAGES.NONE!,
  };
  return { ...result, canSend: false, blockers: [...result.blockers, blocker] };
}

export function createSendCheckService(deps: SendCheckServiceDeps) {
  const restricted = deps.restrictedItemIds ?? quotationSendCheckRepository.restrictedRestaurantItemIds;
  return {
    /**
     * Không truyền `viewer` = chỉ kiểm nội dung báo giá (dùng khi gửi duyệt).
     * Có `viewer` = thêm mục chặn cần duyệt theo quyền của người đang xem.
     */
    async check(quotationId: number, viewer?: { canSendDirect: boolean }): Promise<SendCheckResult> {
      const detail = await loadQuotationDetail(deps.db, deps, quotationId);
      const approval = (r: SendCheckResult) =>
        viewer ? withApprovalBlocker(r, detail.approvalStatus, viewer.canSendDirect) : r;
      if (detail.sentAt || detail.archivedAt || !SENDABLE_STATUSES.has(detail.status))
        return approval(buildSendCheck(detail, [], []));
      const [pricing, restrictedIds] = await Promise.all([
        deps.pricing.get(quotationId),
        restricted(deps.db, quotationId),
      ]);
      return approval(buildSendCheck(detail, pricing.warnings, restrictedIds));
    },
  };
}

export type SendCheckService = ReturnType<typeof createSendCheckService>;
