import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { RESERVED_CODES, TOUR_CODE_PLACEHOLDER, type FeedbackCriterionDef } from './feedback-criteria.js';
import { feedbackRepository } from './feedback.repository.js';
import { feedbackSettingsRepository as repo } from './feedback-settings.repository.js';
import type {
  CreateFeedbackCriterionBody,
  SaveFeedbackFormBody,
  UpdateFeedbackCriterionBody,
} from './feedback-settings.schemas.js';

export interface FeedbackSettingsServiceDeps {
  db: Executor;
  runInTx: TxRunner;
}

type CriterionRow = Awaited<ReturnType<typeof repo.listCriteria>>[number];
type FeedbackSource = 'GOOGLE_FORM' | 'WENJUANXING';

/** Dòng DB → định nghĩa tiêu chí dùng khi đọc CSV và dựng câu hỏi. */
export const toCriterionDef = (c: CriterionRow): FeedbackCriterionDef => ({
  code: c.code,
  label: { vi: c.nameVi, en: c.nameEn, zh: c.nameZh },
  isActive: c.isActive,
});

/** Link riêng của tour: thay MATOUR bằng số báo giá; form không có link điền sẵn thì dùng link chung. */
export const resolveFormUrl = (form: { formUrl: string; prefillUrl: string | null }, tourCode: string) =>
  form.prefillUrl
    ? { url: form.prefillUrl.split(TOUR_CODE_PLACEHOLDER).join(encodeURIComponent(tourCode)), prefilled: true }
    : { url: form.formUrl, prefilled: false };

export function createFeedbackSettingsService({ db, runInTx }: FeedbackSettingsServiceDeps) {
  return {
    listCriteria: () => repo.listCriteria(db),

    createCriterion: (actorId: number, body: CreateFeedbackCriterionBody) =>
      runInTx(actorId, async (trx) => {
        if (RESERVED_CODES.has(body.code))
          throw new BusinessRuleError(`Mã ${body.code} đã dành cho câu hỏi cố định của form.`);
        if (await repo.findCriterionByCode(trx, body.code))
          throw new ConflictError(`Đã có tiêu chí mã ${body.code}.`);
        return repo.insertCriterion(trx, { ...body, sortOrder: await repo.nextSortOrder(trx) });
      }),

    updateCriterion: (actorId: number, id: number, body: UpdateFeedbackCriterionBody) =>
      runInTx(actorId, async (trx) => {
        if (!(await repo.findCriterion(trx, id))) throw new NotFoundError('tiêu chí feedback', id);
        const active = await repo.listCriteria(trx, true);
        if (body.isActive === false && active.length === 1 && active[0]!.id === id)
          throw new BusinessRuleError('Phải còn ít nhất một tiêu chí đang dùng.');
        return repo.updateCriterion(trx, id, body);
      }),

    /** Đặt lại thứ tự: `ids` phải gồm đủ mọi tiêu chí, mỗi tiêu chí một lần. */
    reorder: (actorId: number, ids: number[]) =>
      runInTx(actorId, async (trx) => {
        const all = await repo.listCriteria(trx);
        const known = new Set(all.map((c) => c.id));
        if (new Set(ids).size !== ids.length || ids.length !== all.length || ids.some((id) => !known.has(id)))
          throw new BusinessRuleError('Danh sách thứ tự phải gồm đủ mọi tiêu chí, mỗi tiêu chí một lần.');
        for (const [i, id] of ids.entries()) await repo.setSortOrder(trx, id, i + 1);
        return repo.listCriteria(trx);
      }),

    async listForms() {
      const rows = await repo.listForms(db);
      return rows.map((r) => ({
        source: r.source as FeedbackSource,
        formUrl: r.formUrl,
        prefillUrl: r.prefillUrl,
        updatedAt: r.updatedAt.toISOString(),
      }));
    },

    saveForm: (actorId: number, source: FeedbackSource, body: SaveFeedbackFormBody) =>
      runInTx(actorId, async (trx) => {
        await repo.upsertForm(trx, { source, formUrl: body.formUrl, prefillUrl: body.prefillUrl, updatedBy: actorId });
      }),

    removeForm: (actorId: number, source: FeedbackSource) =>
      runInTx(actorId, async (trx) => {
        await repo.deleteForm(trx, source);
      }),

    /** Link form riêng của một báo giá (mã tour = số báo giá), cho trang Feedback và QR trên PDF HDV (UC-D05). */
    async quotationLinks(quotationId: number) {
      const q = await feedbackRepository.findQuotation(db, quotationId);
      if (!q) throw new NotFoundError('báo giá', quotationId);
      const forms = await repo.listForms(db);
      return forms.map((f) => ({
        source: f.source as FeedbackSource,
        tourCode: q.quotationNumber,
        ...resolveFormUrl(f, q.quotationNumber),
      }));
    },
  };
}

export type FeedbackSettingsService = ReturnType<typeof createFeedbackSettingsService>;
