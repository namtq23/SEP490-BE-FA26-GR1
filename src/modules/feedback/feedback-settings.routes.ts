import { z } from 'zod';
import { IdParamSchema } from '../../docs/common.schemas.js';
import type { AppContext } from '../../app-context.js';
import { defineRoute, type AnyRoute, type HandlerInput } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import {
  CreateFeedbackCriterionBodySchema,
  FeedbackCriterionSchema,
  FeedbackFormSchema,
  FeedbackSourceParamSchema,
  QuotationFeedbackLinkSchema,
  ReorderFeedbackCriteriaBodySchema,
  SaveFeedbackFormBodySchema,
  UpdateFeedbackCriterionBodySchema,
} from './feedback-settings.schemas.js';
import { createFeedbackSettingsService } from './feedback-settings.service.js';

/** Cấu hình dùng chung mọi tour: đọc được ở mọi màn liên quan, chỉ người có quyền danh mục được sửa. */
const canRead = [
  Permission.CatalogView,
  Permission.CatalogManage,
  Permission.QuotationView,
  Permission.QuotationManage,
];
const canWrite = [Permission.CatalogManage];
const canReadQuotation = [Permission.QuotationView, Permission.QuotationManage];

type SourceParam = typeof FeedbackSourceParamSchema;

/** UC-D04: tiêu chí feedback (Cấu hình › Feedback), link form dùng chung, link riêng từng báo giá. */
export function feedbackSettingsRoutes(ctx: AppContext): AnyRoute[] {
  const s = createFeedbackSettingsService({ db: ctx.db, runInTx: ctx.runInTx });
  return [
    defineRoute({
      method: 'get',
      path: '/feedback-criteria',
      summary: 'Danh sách tiêu chí feedback (kể cả đã tắt), theo thứ tự trên form',
      permissions: canRead,
      response: { status: 200, schema: z.array(FeedbackCriterionSchema) },
      handler: () => s.listCriteria(),
    }),
    defineRoute({
      method: 'post',
      path: '/feedback-criteria',
      summary: 'Thêm tiêu chí feedback (thêm vào cuối form); mã không đổi được sau khi tạo',
      permissions: canWrite,
      request: { body: CreateFeedbackCriterionBodySchema },
      response: { status: 201, schema: FeedbackCriterionSchema },
      handler: ({ body, user }: HandlerInput<undefined, undefined, typeof CreateFeedbackCriterionBodySchema>) =>
        s.createCriterion(user.id, body),
    }),
    defineRoute({
      method: 'patch',
      path: '/feedback-criteria/:id',
      summary: 'Sửa tên VI/EN/中文 hoặc bật/tắt tiêu chí feedback',
      permissions: canWrite,
      request: { params: IdParamSchema, body: UpdateFeedbackCriterionBodySchema },
      response: { status: 200, schema: FeedbackCriterionSchema },
      handler: ({
        params,
        body,
        user,
      }: HandlerInput<typeof IdParamSchema, undefined, typeof UpdateFeedbackCriterionBodySchema>) =>
        s.updateCriterion(user.id, params.id, body),
    }),
    defineRoute({
      method: 'put',
      path: '/feedback-criteria/order',
      summary: 'Đặt lại thứ tự tiêu chí trên form (gửi đủ mọi id theo thứ tự mới)',
      permissions: canWrite,
      request: { body: ReorderFeedbackCriteriaBodySchema },
      response: { status: 200, schema: z.array(FeedbackCriterionSchema) },
      handler: ({ body, user }: HandlerInput<undefined, undefined, typeof ReorderFeedbackCriteriaBodySchema>) =>
        s.reorder(user.id, body.ids),
    }),
    defineRoute({
      method: 'get',
      path: '/feedback-forms',
      summary: 'Link Google Form / 问卷星 dùng chung mọi tour',
      permissions: canRead,
      response: { status: 200, schema: z.array(FeedbackFormSchema) },
      handler: () => s.listForms(),
    }),
    defineRoute({
      method: 'put',
      path: '/feedback-forms/:source',
      summary: 'Lưu link form của một nguồn; link điền sẵn chứa MATOUR ở chỗ mã tour',
      permissions: canWrite,
      request: { params: FeedbackSourceParamSchema, body: SaveFeedbackFormBodySchema },
      response: { status: 204 },
      handler: ({ params, body, user }: HandlerInput<SourceParam, undefined, typeof SaveFeedbackFormBodySchema>) =>
        s.saveForm(user.id, params.source, body),
    }),
    defineRoute({
      method: 'delete',
      path: '/feedback-forms/:source',
      summary: 'Gỡ link form của một nguồn',
      permissions: canWrite,
      request: { params: FeedbackSourceParamSchema },
      response: { status: 204 },
      handler: ({ params, user }: HandlerInput<SourceParam, undefined, undefined>) =>
        s.removeForm(user.id, params.source),
    }),
    defineRoute({
      method: 'get',
      path: '/quotations/:id/feedback-links',
      summary: 'Link form riêng của báo giá (đã điền sẵn mã tour = số báo giá), dùng cho QR trên PDF HDV',
      permissions: canReadQuotation,
      request: { params: IdParamSchema },
      response: { status: 200, schema: z.array(QuotationFeedbackLinkSchema) },
      handler: ({ params }: HandlerInput<typeof IdParamSchema, undefined, undefined>) =>
        s.quotationLinks(params.id),
    }),
  ];
}
