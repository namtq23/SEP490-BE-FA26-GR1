import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, ForbiddenError, NotFoundError } from '../../shared/errors/index.js';
import { supplierDocJobs } from '../ai/sources/supplier-doc-jobs.js';
import { opinionsRepository } from '../ai/ait/opinions.repository.js';
import { FEEDBACK_FIELDS, questionTitle } from './feedback-criteria.js';
import { feedbackSettingsRepository } from './feedback-settings.repository.js';
import { toCriterionDef } from './feedback-settings.service.js';
import { parseCsv } from './feedback-csv.js';
import { mapFeedbackRows, type ParsedFeedbackRow } from './feedback-rows.js';
import type {
  FeedbackImportBody,
  FeedbackPreviewBody,
  FeedbackPreviewDto,
  FeedbackSummaryDto,
} from './feedback.schemas.js';
import { feedbackRepository as repo } from './feedback.repository.js';
import { groupStatusRepository } from '../group-operations/group-status.repository.js';

export interface FeedbackServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  aitEnabled?: boolean;
}

type PreviewStatus = FeedbackPreviewDto['rows'][number]['status'];
type AnalyzedRow = ParsedFeedbackRow & { finalStatus: PreviewStatus };

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Feedback gắn với đoàn của báo giá. Chỉ Seller phụ trách (người tạo báo giá) được nhập, và chỉ khi
 * đoàn ở trạng thái "Chờ feedback": tour đã chạy xong, chưa "Hoàn tất"/"Huỷ".
 */
async function loadForWrite(db: Executor, actorId: number, quotationId: number) {
  await groupStatusRepository.sync(db);
  const q = await repo.findQuotation(db, quotationId);
  if (!q) throw new NotFoundError('báo giá', quotationId);
  if (q.createdBy !== actorId) throw new ForbiddenError('Chỉ Seller phụ trách đoàn được nhập feedback.');
  if (q.groupId === null || q.groupStatus !== 'AWAITING_FEEDBACK')
    throw new BusinessRuleError('Chỉ nhập feedback khi đoàn ở trạng thái “Chờ feedback”.');
  return { ...q, groupId: q.groupId };
}

/** Đọc file, nhận cột theo mã, rồi đánh dấu dòng trùng (đã có trong DB hoặc lặp lại trong chính file). */
async function analyze(db: Executor, groupId: number, quotationNumber: string, body: FeedbackPreviewBody) {
  const criteria = (await feedbackSettingsRepository.listCriteria(db)).map(toCriterionDef);
  const mapped = mapFeedbackRows(parseCsv(body.csvText), body.source, quotationNumber, criteria);
  if ('error' in mapped) throw new BusinessRuleError(mapped.error);

  const candidates = mapped.rows.filter((r) => r.status === 'ok' || r.status === 'no_tour_code');
  const existing = await repo.existingHashes(
    db,
    groupId,
    candidates.map((r) => r.responseHash),
  );
  const seen = new Set<string>();
  const rows: AnalyzedRow[] = mapped.rows.map((r) => {
    let finalStatus: PreviewStatus = r.status;
    if (r.status === 'ok' || r.status === 'no_tour_code') {
      if (existing.has(r.responseHash) || seen.has(r.responseHash)) finalStatus = 'duplicate';
      seen.add(r.responseHash);
    }
    return { ...r, finalStatus };
  });
  return { rows, missingCriteria: mapped.missingCriteria };
}

export function createFeedbackService({ db, runInTx, aitEnabled = false }: FeedbackServiceDeps) {
  return {
    /**
     * Bộ câu hỏi chuẩn (UC-D04) theo đúng thứ tự trên form (docs/feedback-form-guide.md):
     * mã tour, họ tên, quốc tịch → các tiêu chí 1–5 đang bật (DB) → giới thiệu 0–10, nhận xét, đồng ý liên hệ.
     */
    async listQuestions() {
      const criteria = (await feedbackSettingsRepository.listCriteria(db, true)).map(toCriterionDef);
      const field = (f: (typeof FEEDBACK_FIELDS)[number]) => ({
        code: f.code,
        kind: 'field' as const,
        label: f.label,
        title: questionTitle(f),
      });
      return [
        ...FEEDBACK_FIELDS.slice(0, 3).map(field),
        ...criteria.map((c) => ({
          code: c.code,
          kind: 'rating' as const,
          label: c.label,
          title: questionTitle(c),
        })),
        ...FEEDBACK_FIELDS.slice(3).map(field),
      ];
    },

    async preview(
      actorId: number,
      quotationId: number,
      body: FeedbackPreviewBody,
    ): Promise<FeedbackPreviewDto> {
      const q = await loadForWrite(db, actorId, quotationId);
      const { rows, missingCriteria } = await analyze(db, q.groupId, q.quotationNumber, body);
      const count = (s: PreviewStatus) => rows.filter((r) => r.finalStatus === s).length;
      return {
        rows: rows.map((r) => ({
          rowNumber: r.rowNumber,
          status: r.finalStatus,
          errors: r.errors,
          tourCode: r.tourCode,
          submittedAtText: r.submittedAtText,
          respondentName: r.respondentName,
          nationality: r.nationality,
          recommendScore: r.recommendScore,
          ratings: r.ratings,
        })),
        missingCriteria,
        counts: {
          ok: count('ok'),
          duplicate: count('duplicate'),
          noTourCode: count('no_tour_code'),
          otherTour: count('other_tour'),
          invalid: count('invalid'),
        },
      };
    },

    /** Nhập dòng hợp lệ + dòng thiếu mã tour mà Sale đã chọn gán; bỏ qua dòng trùng, của tour khác, lỗi. */
    import: (actorId: number, quotationId: number, body: FeedbackImportBody) =>
      runInTx(actorId, async (trx) => {
        const q = await loadForWrite(trx, actorId, quotationId);
        const { rows } = await analyze(trx, q.groupId, q.quotationNumber, body);
        const assign = new Set(body.assignRowNumbers);
        const toInsert = rows.filter(
          (r) => r.finalStatus === 'ok' || (r.finalStatus === 'no_tour_code' && assign.has(r.rowNumber)),
        );

        let imported = 0;
        const insertedIds: number[] = [];
        for (const r of toInsert) {
          const inserted = await repo.insertFeedback(trx, {
            quotationId: q.id,
            groupId: q.groupId,
            source: body.source,
            submittedAtText: r.submittedAtText,
            respondentName: r.respondentName,
            nationality: r.nationality,
            recommendScore: r.recommendScore,
            bestComment: r.bestComment,
            improveComment: r.improveComment,
            contactConsent: r.contactConsent,
            responseHash: r.responseHash,
            importedBy: actorId,
          });
          if (!inserted) continue;
          imported++;
          insertedIds.push(inserted.id);
          await repo.insertScores(
            trx,
            Object.entries(r.ratings).map(([criterionCode, rating]) => ({
              feedbackId: inserted.id,
              criterionCode,
              rating: rating as number,
            })),
          );
        }
        await supplierDocJobs.feedback(trx, insertedIds);
        if (aitEnabled && imported > 0) await opinionsRepository.queue(trx, 'FEEDBACK_OPINION', quotationId);
        return { imported, skipped: rows.length - imported };
      }),

    async summary(quotationId: number): Promise<FeedbackSummaryDto> {
      const q = await repo.findQuotation(db, quotationId);
      if (!q) throw new NotFoundError('báo giá', quotationId);
      const list = q.groupId === null ? [] : await repo.list(db, q.groupId);
      const scores = await repo.scores(
        db,
        list.map((f) => f.id),
      );

      const byFeedback = new Map<number, Record<string, number>>();
      const totals = new Map<string, { sum: number; n: number }>();
      for (const s of scores) {
        const ratings = byFeedback.get(s.feedbackId) ?? {};
        ratings[s.criterionCode] = s.rating;
        byFeedback.set(s.feedbackId, ratings);
        const t = totals.get(s.criterionCode) ?? { sum: 0, n: 0 };
        totals.set(s.criterionCode, { sum: t.sum + s.rating, n: t.n + 1 });
      }
      // Tiêu chí đang bật luôn có mặt; tiêu chí đã tắt chỉ hiện khi báo giá này có điểm cho nó.
      const criteria = await feedbackSettingsRepository.listCriteria(db);
      const averages = Object.fromEntries(
        criteria
          .filter((c) => c.isActive || totals.has(c.code))
          .map((c) => {
            const t = totals.get(c.code);
            return [c.code, t ? round2(t.sum / t.n) : null];
          }),
      );
      const recommends = list.map((f) => f.recommendScore).filter((v): v is number => v !== null);

      return {
        count: list.length,
        averages,
        averageRecommend: recommends.length
          ? round2(recommends.reduce((a, b) => a + b, 0) / recommends.length)
          : null,
        responses: list.map((f) => ({
          id: f.id,
          source: f.source as 'GOOGLE_FORM' | 'WENJUANXING' | 'WEB_FORM',
          submittedAtText: f.submittedAtText,
          respondentName: f.respondentName,
          nationality: f.nationality,
          recommendScore: f.recommendScore,
          bestComment: f.bestComment,
          improveComment: f.improveComment,
          contactConsent: f.contactConsent,
          ratings: byFeedback.get(f.id) ?? {},
          importedAt: f.importedAt.toISOString(),
        })),
      };
    },
  };
}

export type FeedbackService = ReturnType<typeof createFeedbackService>;
