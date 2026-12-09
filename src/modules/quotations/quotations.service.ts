import { randomBytes } from 'node:crypto';
import { requireQuoteRate, vnToday } from '../catalog/exchange-rates.service.js';
import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
import { toPage } from '../../shared/http/pagination.js';
import { assertQuotationManager } from './quotation-access.js';
import {
  loadQuotationDetail,
  requireEditableQuotation,
  requireQuotation,
  type QuotationRepos,
} from './quotation-detail.js';
import type { QuotationVersioningRepository } from './quotation-versioning.repository.js';
import { cloneQuotation, duplicateValidUntil } from './quotation-clone.js';
import type { CreateQuotationBody, QuotationListQuery, UpdateQuotationBody } from './quotations.schemas.js';
import { quotationHistoryRepository as history, versionSummary } from './quotation-history.repository.js';
import { repriceQuotation } from './quotation-repricing.js';
import { sendQuotationInTx, type Sender } from './quotation-send.js';
import { tripDocJobs } from '../ai/trips/trip-doc-jobs.js';
import { draftsTrackingRepository } from '../ai/ait/drafts-tracking.repository.js';
import {
  assertCanQuoteFor as defaultAssertCanQuoteFor,
  type AssertCanQuoteFor,
} from '../partners/partner-access.js';

/** Trường header làm đổi kết quả quy tắc giá → tính lại cả báo giá (SPEC §6.6). */
const PRICING_HEADER_FIELDS = [
  'startDate',
  'endDate',
  'payingGuestCount',
  'focGuestCount',
  'marketSegmentId',
  'markupPercent',
  'currencyCode',
  'supplierFocToCustomer',
] as const;

export interface QuotationsServiceDeps extends QuotationRepos {
  aitEnabled?: boolean;
  db: Executor;
  runInTx: TxRunner;
  versioning: QuotationVersioningRepository;
  now?: () => Date;
  /** Tỷ giá VND/USD của kỳ chứa ngày lập (mặc định đọc Cấu hình › Tỷ giá). */
  rateFor?: (db: Executor, date: string) => Promise<number>;
  /** Báo giá MỚI (tạo / nhân bản) chỉ cho mã khách người tạo phụ trách (specs/truong-bp-sale §5). */
  assertCanQuoteFor?: AssertCanQuoteFor;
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
  const rateFor = deps.rateFor ?? requireQuoteRate;
  const assertCanQuoteFor = deps.assertCanQuoteFor ?? defaultAssertCanQuoteFor;

  /**
   * Tỷ giá chốt vào báo giá mới: USD/VND lấy kỳ Tổng quản cấu hình chứa ngày lập (giờ VN), bỏ qua số client
   * gửi; cặp tiền khác (hiếm, dữ liệu cũ) vẫn nhận số client gửi.
   */
  async function quoteRate(executor: Executor, input: CreateQuotationBody): Promise<number> {
    if (input.currencyCode === 'USD' && input.exchangeRateBaseCurrency === 'VND')
      return rateFor(executor, vnToday(now()));
    if (input.exchangeRate === undefined)
      throw new BusinessRuleError('Nhập tỷ giá cho cặp tiền này.', [
        { path: 'exchangeRate', message: 'Bắt buộc' },
      ]);
    return input.exchangeRate;
  }
  const detail = (id: number, executor: Executor = db) => loadQuotationDetail(executor, repos, id);

  /** Chạy thao tác vòng đời trong transaction rồi trả chi tiết mới nhất. */
  const lifecycle = (actorId: number, id: number, action: (trx: Executor) => Promise<void>) =>
    runInTx(actorId, async (trx) => {
      const q = await requireQuotation(trx, repos, id);
      await assertQuotationManager(trx, q, actorId);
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

    async statusHistory(id: number) {
      await requireQuotation(db, repos, id);
      return deps.quotations.listStatusHistory(db, id);
    },

    applyVersion: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        const q = await requireQuotation(trx, repos, id);
        await assertQuotationManager(trx, q, actorId);
        await history.lock(trx, q.quotationNumber);
        if (q.status !== 'CONFIRMED' || q.archivedAt)
          throw new BusinessRuleError('Chỉ áp dụng được phiên bản đã xác nhận và chưa lưu trữ/xoá.');
        await deps.quotations.attachGroup(trx, id);
        await history.select(trx, q.quotationNumber, q.versionNumber, actorId);
        return detail(id, trx);
      }),

    async list(actorId: number, query: QuotationListQuery, reviewer = false, ownOnly = false) {
      const createdById = query.createdBy === 'me' ? actorId : query.createdBy;
      const managedById = query.access === 'mine' ? actorId : undefined;
      const { rows, total } = await deps.quotations.list(db, {
        ...query,
        createdById,
        viewerId: actorId,
        reviewer,
        ownOnly,
        managedById,
      });
      return toPage(rows, total, query);
    },

    create: (actorId: number, input: CreateQuotationBody) =>
      runInTx(actorId, async (trx) => {
        await assertCanQuoteFor(trx, input.partnerAgentId, actorId);
        const exchangeRate = await quoteRate(trx, input);
        const id = await deps.quotations.insert(trx, {
          ...input,
          exchangeRate,
          quotationNumber: input.quotationNumber ?? generateQuotationNumber(now()),
          createdBy: actorId,
        });
        return detail(id, trx);
      }),

    update: (actorId: number, id: number, input: UpdateQuotationBody) =>
      runInTx(actorId, async (trx) => {
        const q = await requireEditableQuotation(trx, repos, id);
        await assertQuotationManager(trx, q, actorId);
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
        // Vừa tắt "FOC NCC giảm giá bán": trả SL tính bán về bằng SL trước khi tính lại.
        if (input.supplierFocToCustomer === false && q.supplierFocToCustomer)
          await deps.items.resetServiceSaleQuantities(trx, id);
        if (PRICING_HEADER_FIELDS.some((k) => input[k] !== undefined)) await repriceQuotation(trx, id);
        return detail(id, trx);
      }),

    send: (sender: Sender, id: number) =>
      lifecycle(sender.id, id, (trx) => sendQuotationInTx(trx, repos, id, sender)),
    confirm: (actorId: number, id: number) =>
      lifecycle(actorId, id, async (trx) => {
        const q = await requireQuotation(trx, repos, id);
        await history.lock(trx, q.quotationNumber);
        await deps.quotations.confirm(trx, id);
        if (deps.aitEnabled) await draftsTrackingRepository.confirmed(trx, id);
        await history.select(trx, q.quotationNumber, q.versionNumber, actorId);
        // BE-AIR-05: chương trình đã chốt vào kho tìm chuyến giống (cùng transaction).
        await tripDocJobs.quotation(trx, id);
      }),
    /**
     * Xoá báo giá nháp (xoá mềm qua deleted_at — guard_quotation chỉ cho bản DRAFT/READY chưa gửi,
     * chưa có dự toán). Chỉ sale đang phụ trách mã khách; bản đã gửi thì dùng Huỷ / Lưu trữ.
     */
    remove: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        const q = await requireEditableQuotation(trx, repos, id);
        await assertQuotationManager(trx, q, actorId);
        await deps.quotations.update(trx, id, { deletedAt: now() });
      }),

    cancel: (actorId: number, id: number, reason: string) =>
      lifecycle(actorId, id, async (trx) => {
        await deps.quotations.cancel(trx, id, reason);
        await tripDocJobs.quotation(trx, id);
      }),

    /** UC-Q07: đối tác đang xem xét bản đã gửi — chỉ đọc, chờ khách chốt/phản hồi. */
    markUnderReview: (actorId: number, id: number, reason: string) =>
      lifecycle(actorId, id, (trx) => deps.quotations.markUnderReview(trx, id, reason)),

    /** Sao chép header (version+1, DRAFT) + dòng + phương án + nối dòng + điều khoản + bậc khách trong 1 transaction. */
    createVersion: (actorId: number, id: number, input: { validUntil?: string; reason?: string }) =>
      runInTx(actorId, async (trx) => {
        const source = await requireQuotation(trx, repos, id);
        await assertQuotationManager(trx, source, actorId);
        await history.lock(trx, source.quotationNumber);
        const group = await deps.quotations.activeGroupInFamily(trx, source.quotationNumber);
        if (group && group.status !== 'PREPARING')
          throw new BusinessRuleError(
            'Đoàn của báo giá đã chạy nên báo giá bị khoá, không lập phiên bản mới.',
          );
        const newId = await cloneQuotation(trx, deps, actorId, id, {
          // Người tạo của cả mã báo giá không đổi khi người được cấp lập phiên bản mới: đoàn
          // (seller_id = created_by) và quyền xoá/cấp quyền vẫn thuộc người tạo. audit_log ghi người thao tác.
          createdBy: source.createdBy,
          quotationNumber: source.quotationNumber,
          versionNumber: await deps.quotations.nextVersionNumber(trx, source.quotationNumber),
          versionReason: input.reason?.trim() ?? null,
          validUntil: input.validUntil ?? source.validUntil,
          // Mốc "đặt trước N ngày" theo bản gốc, để sửa báo giá không làm mất ưu đãi đặt sớm.
          pricingDate: source.pricingDate,
        });
        return detail(newId, trx);
      }),

    /**
     * Nhân bản thành báo giá MỚI (mã mới, v1, DRAFT) để làm cho đoàn khác: sao chép như tạo phiên bản,
     * nhưng không chung lịch sử phiên bản, mốc tính giá là hôm nay, hạn báo giá giữ số ngày hiệu lực
     * của bản gốc. Bản nguồn ở trạng thái nào cũng được (kể cả đã gửi/huỷ). Chỉ sale đang phụ trách mã khách.
     */
    duplicate: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        const source = await requireQuotation(trx, repos, id);
        await assertCanQuoteFor(trx, source.partnerAgentId, actorId);
        const newId = await cloneQuotation(trx, deps, actorId, id, {
          quotationNumber: generateQuotationNumber(now()),
          versionNumber: 1,
          versionReason: null,
          validUntil: duplicateValidUntil(source, now()),
        });
        return detail(newId, trx);
      }),

    generateCostEstimate: (
      actorId: number,
      id: number,
      input: { estimateNumber?: string; versionNumber: number },
    ) =>
      runInTx(actorId, async (trx) => {
        const q = await requireQuotation(trx, repos, id);
        await assertQuotationManager(trx, q, actorId);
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
