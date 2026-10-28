import { randomBytes } from 'node:crypto';
import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { NotFoundError } from '../../shared/errors/index.js';
import { toPage } from '../../shared/http/pagination.js';
import {
  loadQuotationDetail,
  requireEditableQuotation,
  requireQuotation,
  type QuotationRepos,
} from './quotation-detail.js';
import type { QuotationVersioningRepository } from './quotation-versioning.repository.js';
import { cloneQuotationTour } from './quotation-itinerary.repository.js';
import type { CreateQuotationBody, QuotationListQuery, UpdateQuotationBody } from './quotations.schemas.js';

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
      await requireQuotation(trx, repos, id);
      await action(trx);
      return detail(id, trx);
    });

  return {
    get: (id: number) => detail(id),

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
        await requireEditableQuotation(trx, repos, id);
        await deps.quotations.update(trx, id, input);
        return detail(id, trx);
      }),

    send: (actorId: number, id: number) => lifecycle(actorId, id, (trx) => deps.quotations.send(trx, id)),
    confirm: (actorId: number, id: number) =>
      lifecycle(actorId, id, (trx) => deps.quotations.confirm(trx, id)),
    cancel: (actorId: number, id: number, reason: string) =>
      lifecycle(actorId, id, (trx) => deps.quotations.cancel(trx, id, reason)),

    /** Sao chép header (version+1, DRAFT) + dòng + phương án + nối dòng + điều khoản + bậc khách trong 1 transaction. */
    createVersion: (actorId: number, id: number, input: { validUntil?: string }) =>
      runInTx(actorId, async (trx) => {
        await requireQuotation(trx, repos, id);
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
          status: 'DRAFT',
        });
        await deps.versioning.copyChildren(trx, id, newId, isolated.mapping);
        return detail(newId, trx);
      }),

    generateCostEstimate: (
      actorId: number,
      id: number,
      input: { estimateNumber?: string; versionNumber: number },
    ) =>
      runInTx(actorId, async (trx) => {
        const q = await requireQuotation(trx, repos, id);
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
