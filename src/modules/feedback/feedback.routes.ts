import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { IdParamSchema } from '../../docs/common.schemas.js';
import { defineRoute, type HandlerInput } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { AppError } from '../../shared/errors/index.js';
import { API_PREFIX, type AppModule } from '../module.js';
import {
  FeedbackTokenParamSchema,
  GroupFeedbackFormSchema,
  PublicFeedbackBodySchema,
  PublicFeedbackFormSchema,
} from './public-feedback.schemas.js';
import { createPublicFeedbackService } from './public-feedback.service.js';
import {
  FeedbackImportBodySchema,
  FeedbackImportResultSchema,
  FeedbackPreviewBodySchema,
  FeedbackPreviewSchema,
  FeedbackQuestionSchema,
  FeedbackSummarySchema,
} from './feedback.schemas.js';
import { feedbackSettingsRoutes } from './feedback-settings.routes.js';
import { createFeedbackService } from './feedback.service.js';
import { FeedbackReportQuerySchema, FeedbackReportSchema } from './feedback-report.schemas.js';
import { createFeedbackReportService } from './feedback-report.service.js';

const canRead = [Permission.QuotationView, Permission.QuotationManage];
const canWrite = [Permission.QuotationManage];

/**
 * Feedback của khách sau tour. UC-D04: bộ câu hỏi chuẩn VI/EN/中文 dùng chung mọi tour.
 * UC-D06: import CSV của Google Form và 问卷星 vào báo giá (xem trước → nhập), chống nhập trùng.
 */
export const feedbackModule: AppModule = {
  tag: {
    name: 'Feedback',
    description: 'Feedback của khách sau tour: tiêu chí, link form (UC-D04), import CSV (UC-D06)',
  },
  basePath: API_PREFIX,
  routes: (ctx) => {
    const s = createFeedbackService({ db: ctx.db, runInTx: ctx.runInTx, aitEnabled: ctx.env.AIT_ENABLED });
    const report = createFeedbackReportService({ db: ctx.db });
    const publicForm = createPublicFeedbackService({
      db: ctx.db,
      listQuestions: () => s.listQuestions(),
      aitEnabled: ctx.env.AIT_ENABLED,
    });
    // Cả đoàn hay dùng chung wifi xe/khách sạn (một IP) → giới hạn theo IP + link form, đủ rộng cho ~60 khách.
    const submitLimiter = rateLimit({
      windowMs: 10 * 60_000,
      limit: 60,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      keyGenerator: (req) => `${ipKeyGenerator(req.ip ?? '')}:${String(req.params.token ?? '')}`,
      handler: (_req, _res, next) =>
        next(new AppError(429, 'TOO_MANY_REQUESTS', 'Gửi quá nhiều lần, vui lòng thử lại sau ít phút')),
    });

    return [
      defineRoute({
        method: 'get',
        path: '/feedback-questions',
        summary: 'Bộ câu hỏi feedback chuẩn (mã, nhãn VI/EN/中文, tiêu đề để dán vào form)',
        permissions: [...canRead, Permission.CatalogView, Permission.CatalogManage],
        response: { status: 200, schema: z.array(FeedbackQuestionSchema) },
        handler: () => s.listQuestions(),
      }),
      defineRoute({
        method: 'get',
        path: '/quotations/:id/feedback',
        summary: 'Feedback đã nhập của báo giá: điểm trung bình theo tiêu chí và từng phản hồi',
        permissions: canRead,
        request: { params: IdParamSchema },
        response: { status: 200, schema: FeedbackSummarySchema },
        handler: ({ params }: HandlerInput<typeof IdParamSchema, undefined, undefined>) =>
          s.summary(params.id),
      }),
      defineRoute({
        method: 'post',
        path: '/quotations/:id/feedback/preview',
        summary: 'Xem trước file CSV feedback: dòng hợp lệ, trùng, thiếu mã tour, của tour khác, lỗi',
        permissions: canWrite,
        request: { params: IdParamSchema, body: FeedbackPreviewBodySchema },
        response: { status: 200, schema: FeedbackPreviewSchema },
        handler: ({
          params,
          body,
          user,
        }: HandlerInput<typeof IdParamSchema, undefined, typeof FeedbackPreviewBodySchema>) =>
          s.preview(user.id, params.id, body),
      }),
      defineRoute({
        method: 'post',
        path: '/quotations/:id/feedback/import',
        summary: 'Nhập file CSV feedback vào báo giá (bỏ qua dòng trùng)',
        permissions: canWrite,
        request: { params: IdParamSchema, body: FeedbackImportBodySchema },
        response: { status: 200, schema: FeedbackImportResultSchema },
        handler: ({
          params,
          body,
          user,
        }: HandlerInput<typeof IdParamSchema, undefined, typeof FeedbackImportBodySchema>) =>
          s.import(user.id, params.id, body),
      }),
      defineRoute({
        method: 'get',
        path: '/feedback-report',
        summary: 'Báo cáo feedback (UC-D08): điểm TB theo tour, đối tác, tháng kết thúc tour và tiêu chí',
        permissions: [Permission.QuotationView],
        request: { query: FeedbackReportQuerySchema },
        response: { status: 200, schema: FeedbackReportSchema },
        handler: ({ query }: HandlerInput<undefined, typeof FeedbackReportQuerySchema, undefined>) =>
          report.report(query),
      }),
      defineRoute({
        method: 'get',
        path: '/public/feedback/:token',
        summary:
          'Form feedback công khai của đoàn (khách không đăng nhập): tên tour, ngày, câu hỏi, còn mở không',
        auth: false,
        request: { params: FeedbackTokenParamSchema },
        response: { status: 200, schema: PublicFeedbackFormSchema },
        handler: ({ params }: HandlerInput<typeof FeedbackTokenParamSchema, undefined, undefined>) =>
          publicForm.form(params.token),
      }),
      defineRoute({
        method: 'post',
        path: '/public/feedback/:token',
        summary: 'Khách gửi feedback qua form của hệ thống (đoàn đang chạy hoặc chờ feedback)',
        auth: false,
        middlewares: [submitLimiter],
        request: { params: FeedbackTokenParamSchema, body: PublicFeedbackBodySchema },
        response: { status: 201, schema: z.object({ ok: z.boolean() }) },
        handler: ({
          params,
          body,
        }: HandlerInput<typeof FeedbackTokenParamSchema, undefined, typeof PublicFeedbackBodySchema>) =>
          publicForm.submit(params.token, body),
      }),
      defineRoute({
        method: 'get',
        path: '/quotations/:id/feedback-form',
        summary: 'Link form feedback của đoàn (token) để gửi khách / in QR cho HDV',
        permissions: canRead,
        request: { params: IdParamSchema },
        response: { status: 200, schema: GroupFeedbackFormSchema },
        handler: ({ params }: HandlerInput<typeof IdParamSchema, undefined, undefined>) =>
          publicForm.groupForm(params.id),
      }),
      ...feedbackSettingsRoutes(ctx),
    ];
  },
};
