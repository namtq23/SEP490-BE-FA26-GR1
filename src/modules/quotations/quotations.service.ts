import { singleSupplementState } from './quotation-single-supplement.js';
import { randomBytes } from 'node:crypto';
import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, ForbiddenError, NotFoundError } from '../../shared/errors/index.js';
import { toPage } from '../../shared/http/pagination.js';
import {
  loadQuotationDetail,
  assertProgramOwner,
  requireEditableQuotation,
  requireQuotation,
  type QuotationRepos,
} from './quotation-detail.js';
import type { QuotationVersioningRepository } from './quotation-versioning.repository.js';
import { cloneQuotationTour } from './quotation-itinerary.repository.js';
import type { CreateQuotationBody, QuotationListQuery, UpdateQuotationBody } from './quotations.schemas.js';
import { quotationHistoryRepository as history, versionSummary } from './quotation-history.repository.js';
import { quotationPricingContextRepository } from './quotation-pricing-context.repository.js';
import { repriceQuotation } from './quotation-repricing.js';
import { quotationPaxTiers } from './quotation-pax-tiers.js';
import { paxTierPriceSnapshot } from './quotation-pax-tier-snapshot.js';

/** Trường header làm đổi kết quả quy tắc giá → tính lại cả báo giá (SPEC §6.6). */
const PRICING_HEADER_FIELDS = [
  'startDate',
  'endDate',
  'payingGuestCount',
  'focGuestCount',
  'marketSegmentId',
  'markupPercent',
  'currencyCode',
  'exchangeRate',
  'exchangeRateBaseCurrency',
] as const;

export interface QuotationsServiceDeps extends QuotationRepos {
  db: Executor;
  runInTx: TxRunner;
  versioning: QuotationVersioningRepository;
  now?: () => Date;
}

/** Số báo giá tự sinh: BG-YYYYMMDD-XXXX (XXXX ngẫu nhiên; ràng buộc UNIQUE ở DB là chốt cuối). */
export function generateQuotationNumber(now: Date): string {
  const ymd = now.toISOString().slice(0, 10).replaceAll('-', '');
  return `BG-${ymd}-${randomBytes(2).toString('hex').toUpperCase()}`;
}

export function createQuotationsService(deps: QuotationsServiceDeps) {
  const { db, runInTx } = deps;
  const repos: QuotationRepos = { quotations: deps.quotations, items: deps.items };
  const now = deps.now ?? (() => new Date());
  const detail = (id: number, executor: Executor = db) => loadQuotationDetail(executor, repos, id);

  /** Chạy thao tác vòng đời trong transaction rồi trả chi tiết mới nhất. */
  const lifecycle = (actorId: number, id: number, action: (trx: Executor) => Promise<void>) =>
    runInTx(actorId, async (trx) => {
      const q = await requireQuotation(trx, repos, id);
      assertProgramOwner(q, actorId);
      await action(trx);
      return detail(id, trx);
    });

  return {
    get: (id: number) => detail(id),

    async history(id: number) {
      const q = await requireQuotation(db, repos, id);
      return versionSummary(
        await history.list(db, q.quotationNumber),
        (await history.applied(db, q.quotationNumber))?.id ?? null,
      );
    },

    applyVersion: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        const q = await requireQuotation(trx, repos, id);
        if (q.createdBy !== actorId)
          throw new ForbiddenError('Chỉ người tạo được chọn phiên bản áp dụng của báo giá này.');
        await history.lock(trx, q.quotationNumber);
        if (q.status !== 'CONFIRMED' || q.archivedAt)
          throw new BusinessRuleError('Chỉ áp dụng được phiên bản đã xác nhận và chưa lưu trữ/xoá.');
        await history.select(trx, q.quotationNumber, q.versionNumber, actorId);
        return detail(id, trx);
      }),

    async list(actorId: number, query: QuotationListQuery) {
      const createdById = query.createdBy === 'me' ? actorId : query.createdBy;
      const { rows, total } = await deps.quotations.list(db, { ...query, createdById });
      return toPage(rows, total, query);
    },

    create: (actorId: number, input: CreateQuotationBody) =>
      runInTx(actorId, async (trx) => {
        const id = await deps.quotations.insert(trx, {
          ...input,
          quotationNumber: input.quotationNumber ?? generateQuotationNumber(now()),
          createdBy: actorId,
        });
        return detail(id, trx);
      }),

    update: (actorId: number, id: number, input: UpdateQuotationBody) =>
      runInTx(actorId, async (trx) => {
        const q = await requireEditableQuotation(trx, repos, id);
        assertProgramOwner(q, actorId);
        if (q.tourCode?.startsWith('QG-')) {
          if (input.tourId !== undefined && input.tourId !== q.tourId)
            throw new BusinessRuleError(
              'Không thay tourId của chương trình đoàn; tạo báo giá mới từ tour mẫu.',
            );
          const start = input.startDate ?? q.startDate;
          const duration = Math.round((Date.parse(q.endDate) - Date.parse(q.startDate)) / 86400000);
          const end = new Date(`${start}T00:00:00Z`);
          end.setUTCDate(end.getUTCDate() + duration);
          const endDate = end.toISOString().slice(0, 10);
          if (input.endDate !== undefined && input.endDate !== endDate)
            throw new BusinessRuleError(
              'Ngày kết thúc phải khớp số ngày chương trình. Thêm ngày trong lịch trình nếu cần kéo dài.',
            );
          input = { ...input, endDate };
        }
        await deps.quotations.update(trx, id, input);
        if (PRICING_HEADER_FIELDS.some((k) => input[k] !== undefined)) await repriceQuotation(trx, id);
        return detail(id, trx);
      }),

    send: (actorId: number, id: number) =>
      lifecycle(actorId, id, async (trx) => {
        const rows = await deps.items.listItems(trx, id);
        if (rows.some((i) => i.priceSource === 'REQUESTED' && i.sourceUnitPrice === null && !i.isApplied))
          throw new BusinessRuleError('Còn dịch vụ chờ giá. Nhập/chọn giá hoặc xoá dịch vụ trước khi gửi.');
        const review = await detail(id, trx);
        if (review.invalidPriceItemIds.length)
          throw new BusinessRuleError(
            'Có giá không phù hợp với ngày dùng, phân khúc, đơn vị hoặc dịch vụ. Chọn lại giá trước khi gửi.',
          );
        // Phụ thu phòng đơn tự tính được chốt vào báo giá lúc gửi (bản chụp và bản in lấy số này).
        const supplement = await singleSupplementState(trx, repos, id);
        if (supplement.manual === null && supplement.auto > 0)
          await deps.quotations.update(trx, id, { singleRoomSupplement: supplement.auto });
        // UC-Q02: chốt bảng giá bậc ngay lúc gửi; báo giá đã gửi đọc lại từ export_snapshot.
        const tierPrices = paxTierPriceSnapshot(await quotationPaxTiers(trx, id));
        await deps.quotations.send(trx, id, tierPrices);
      }),
    confirm: (actorId: number, id: number) =>
      lifecycle(actorId, id, async (trx) => {
        const q = await requireQuotation(trx, repos, id);
        await history.lock(trx, q.quotationNumber);
        await deps.quotations.confirm(trx, id);
        await history.select(trx, q.quotationNumber, q.versionNumber, actorId);
      }),
    /**
     * Xoá báo giá nháp (xoá mềm qua deleted_at — guard_quotation chỉ cho bản DRAFT/READY chưa gửi,
     * chưa có dự toán). Chỉ người tạo; bản đã gửi thì dùng Huỷ / Lưu trữ.
     */
    remove: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        const q = await requireEditableQuotation(trx, repos, id);
        if (q.createdBy !== actorId) throw new ForbiddenError('Chỉ người tạo được xoá báo giá nháp này.');
        await deps.quotations.update(trx, id, { deletedAt: now() });
      }),

    cancel: (actorId: number, id: number, reason: string) =>
      lifecycle(actorId, id, (trx) => deps.quotations.cancel(trx, id, reason)),

    /** Sao chép header (version+1, DRAFT) + dòng + phương án + nối dòng + điều khoản + bậc khách trong 1 transaction. */
    createVersion: (actorId: number, id: number, input: { validUntil?: string; reason?: string }) =>
      runInTx(actorId, async (trx) => {
        const source = await requireQuotation(trx, repos, id);
        if (source.createdBy !== actorId)
          throw new ForbiddenError('Chỉ người tạo được tạo phiên bản của báo giá này.');
        await history.lock(trx, source.quotationNumber);
        const src = await deps.quotations.findRaw(trx, id);
        if (!src) throw new NotFoundError('báo giá', id);
        const versionNumber = await deps.quotations.nextVersionNumber(trx, src.quotationNumber);
        const isolated = await cloneQuotationTour(trx, src.tourId, actorId);
        const newId = await deps.quotations.insert(trx, {
          tourId: isolated.tourId,
          partnerAgentId: src.partnerAgentId,
          marketSegmentId: src.marketSegmentId,
          createdBy: actorId,
          quotationNumber: src.quotationNumber,
          versionNumber,
          versionReason: input.reason?.trim() ?? null,
          startDate: src.startDate,
          endDate: src.endDate,
          payingGuestCount: src.payingGuestCount,
          focGuestCount: src.focGuestCount,
          currencyCode: src.currencyCode,
          exchangeRateBaseCurrency: src.exchangeRateBaseCurrency,
          exchangeRate: src.exchangeRate,
          markupPercent: src.markupPercent,
          isNoShopping: src.isNoShopping,
          singleRoomSupplement: src.singleRoomSupplement,
          validUntil: input.validUntil ?? src.validUntil,
          // Mốc "đặt trước N ngày" theo bản gốc, để sửa báo giá không làm mất ưu đãi đặt sớm.
          pricingDate: src.pricingDate,
          status: 'DRAFT',
        });
        await deps.versioning.copyChildren(trx, id, newId, isolated.mapping);
        // Giữ nguyên số đã chốt và quyết định bật/tắt; không tính lại (SPEC §6.6).
        await quotationPricingContextRepository.copyAdjustments(trx, id, newId);
        return detail(newId, trx);
      }),

    generateCostEstimate: (
      actorId: number,
      id: number,
      input: { estimateNumber?: string; versionNumber: number },
    ) =>
      runInTx(actorId, async (trx) => {
        const q = await requireQuotation(trx, repos, id);
        // UC-Q06: dự toán lập sau khi khách xác nhận (DB cho phép cả bản nháp — chặn ở đây cho rõ nghiệp vụ).
        if (q.status !== 'CONFIRMED')
          throw new BusinessRuleError('Chỉ lập dự toán cho báo giá đã được khách xác nhận.');
        if ((await deps.quotations.listCostEstimates(trx, id)).length)
          throw new BusinessRuleError('Báo giá này đã có dự toán. Dự toán là bản chốt, không lập lại.');
        const estimateNumber = input.estimateNumber ?? `DT-${q.quotationNumber}-v${q.versionNumber}`;
        const estimateId = await deps.quotations.generateCostEstimate(
          trx,
          id,
          estimateNumber,
          input.versionNumber,
        );
        const summary = await deps.quotations.findCostEstimate(trx, estimateId);
        if (!summary) throw new NotFoundError('dự toán', estimateId);
        return summary;
      }),

    async listCostEstimates(id: number) {
      await requireQuotation(db, repos, id);
      return deps.quotations.listCostEstimates(db, id);
    },

    /** Bản đã gửi khách (export_snapshot) hoặc bản xem trước nếu chưa gửi. Không chứa giá vốn. */
    async snapshot(id: number) {
      await requireQuotation(db, repos, id);
      const row = await deps.quotations.findExportSnapshot(db, id);
      if (row?.sentAt) return { final: true, sentAt: row.sentAt, snapshot: row.exportSnapshot };
      return { final: false, sentAt: null, snapshot: await deps.quotations.previewSnapshot(db, id) };
    },
  };
}

export type QuotationsService = ReturnType<typeof createQuotationsService>;
