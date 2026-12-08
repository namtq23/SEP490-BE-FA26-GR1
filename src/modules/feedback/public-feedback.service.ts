import { createHash, randomUUID } from 'node:crypto';
import type { Kysely } from 'kysely';
import type { DB } from '../../db/database.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
import { groupStatusRepository } from '../group-operations/group-status.repository.js';
import { feedbackRepository } from './feedback.repository.js';
import { feedbackSettingsRepository } from './feedback-settings.repository.js';
import type { PublicFeedbackBody } from './public-feedback.schemas.js';
import { publicFeedbackRepository as repo } from './public-feedback.repository.js';
import { opinionsRepository } from '../ai/ait/opinions.repository.js';
import { supplierDocJobs } from '../ai/sources/supplier-doc-jobs.js';

/** Khách gửi được khi đoàn đang chạy (HDV phát QR ngày cuối) hoặc chờ feedback; hoàn tất / huỷ → đóng form. */
export const FEEDBACK_OPEN_STATUSES: ReadonlySet<string> = new Set(['RUNNING', 'AWAITING_FEEDBACK']);

const notFound = () => new NotFoundError('form feedback');

/**
 * Form feedback của chính hệ thống (thay Google Form / 问卷星): link công khai theo token của đoàn, khách
 * không đăng nhập. Phản hồi lưu vào cùng bảng với CSV cũ (source = WEB_FORM, imported_by = NULL) nên màn
 * đoàn và báo cáo feedback dùng lại nguyên vẹn. Ghi không có người thao tác → audit_log.user_id = NULL.
 */
export function createPublicFeedbackService({
  db,
  listQuestions,
  aitEnabled = false,
}: {
  db: Kysely<DB>;
  listQuestions: () => Promise<{ code: string; kind: 'field' | 'rating' }[]>;
  aitEnabled?: boolean;
}) {
  return {
    async form(token: string) {
      // Trạng thái đoàn tự chuyển theo ngày (RUNNING → AWAITING_FEEDBACK); đồng bộ trước khi báo mở/đóng.
      await groupStatusRepository.sync(db);
      const g = await repo.byToken(db, token);
      if (!g) throw notFound();
      return {
        tourName: g.tourName,
        startDate: String(g.startDate),
        endDate: String(g.endDate),
        open: FEEDBACK_OPEN_STATUSES.has(g.status),
        questions: (await listQuestions()).filter((q) => q.code !== 'TOUR_CODE'),
      };
    },

    async submit(token: string, body: PublicFeedbackBody) {
      // Bot điền ô ẩn → trả như thành công để không lộ cơ chế, không lưu gì.
      if (body.website) return { ok: true };
      return db.transaction().execute(async (trx) => {
        await groupStatusRepository.sync(trx);
        const g = await repo.byToken(trx, token);
        if (!g) throw notFound();
        if (!g.quotationId || !FEEDBACK_OPEN_STATUSES.has(g.status))
          throw new BusinessRuleError('Form feedback của đoàn này đã đóng.');
        const active = new Set((await feedbackSettingsRepository.listCriteria(trx, true)).map((c) => c.code));
        const ratings = Object.entries(body.ratings).filter(([code]) => active.has(code));
        const hasAnswer = ratings.length > 0 || body.recommend != null || !!body.best || !!body.improve;
        if (!hasAnswer) throw new BusinessRuleError('Chấm ít nhất một tiêu chí hoặc viết nhận xét.');
        const inserted = await feedbackRepository.insertFeedback(trx, {
          quotationId: g.quotationId,
          groupId: g.id,
          source: 'WEB_FORM',
          submittedAtText: new Date().toISOString(),
          respondentName: body.name,
          nationality: body.nationality,
          recommendScore: body.recommend ?? null,
          bestComment: body.best,
          improveComment: body.improve,
          contactConsent: body.consent ?? null,
          // Mỗi lần gửi là một phản hồi riêng: hash ngẫu nhiên, không chống trùng theo nội dung.
          responseHash: createHash('sha256').update(randomUUID()).digest('hex'),
          importedBy: null,
        });
        if (!inserted) throw new BusinessRuleError('Không lưu được phản hồi, vui lòng gửi lại.');
        await feedbackRepository.insertScores(
          trx,
          ratings.map(([criterionCode, rating]) => ({ feedbackId: inserted.id, criterionCode, rating })),
        );
        if (aitEnabled) {
          await supplierDocJobs.feedback(trx, [inserted.id]);
          await opinionsRepository.queue(trx, 'FEEDBACK_OPINION', g.quotationId);
        }
        return { ok: true };
      });
    },

    /** Link form của đoàn gắn với báo giá — cho màn đoàn và trang in HDV. */
    async groupForm(quotationId: number) {
      const g = await repo.byQuotation(db, quotationId);
      if (!g) throw new BusinessRuleError('Báo giá chưa có đoàn nên chưa có form feedback.');
      return { token: g.feedbackToken, open: FEEDBACK_OPEN_STATUSES.has(g.status), groupStatus: g.status };
    },
  };
}

export type PublicFeedbackService = ReturnType<typeof createPublicFeedbackService>;
