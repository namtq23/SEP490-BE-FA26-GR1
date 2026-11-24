import { z } from 'zod';
import { IdParamSchema } from '../../docs/common.schemas.js';
import { defineRoute, type HandlerInput } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { API_PREFIX, type AppModule } from '../module.js';
import {
  SurveyCreateBodySchema,
  SurveyListQuerySchema,
  SurveyPrepareQuerySchema,
  SurveyReviewBodySchema,
  SurveyUpdateBodySchema,
} from './surveys.schemas.js';
import { createSurveysService } from './surveys.service.js';

const canRead = [Permission.SupplierView, Permission.SupplierManage];
const canWrite = [Permission.SupplierManage];

export const surveysModule: AppModule = {
  tag: { name: 'Surveys', description: 'Khảo sát & đánh giá nhà cung cấp' },
  basePath: API_PREFIX,
  routes: (ctx) => {
    const s = createSurveysService({ db: ctx.db, runInTx: ctx.runInTx });

    return [
      defineRoute({
        method: 'get',
        path: '/survey-criteria',
        summary: 'Danh sách tiêu chí khảo sát mặc định',
        permissions: canRead,
        response: { status: 200, schema: z.array(z.any()) },
        handler: () => s.listCriteria(),
      }),
      defineRoute({
        method: 'get',
        path: '/surveys/latest',
        summary: 'Điểm đánh giá gần nhất theo từng nhà cung cấp',
        permissions: canRead,
        response: { status: 200, schema: z.record(z.string(), z.any()) },
        handler: () => s.listLatestBySupplier(),
      }),
      defineRoute({
        method: 'get',
        path: '/surveys/prepare',
        summary: 'Chuẩn bị khung phiếu khảo sát mới cho NCC',
        permissions: canWrite,
        request: { query: SurveyPrepareQuerySchema },
        response: { status: 200, schema: z.any() },
        handler: ({ query }: HandlerInput<undefined, typeof SurveyPrepareQuerySchema, undefined>) =>
          s.prepare(query.supplierId),
      }),
      defineRoute({
        method: 'get',
        path: '/surveys',
        summary: 'Danh sách phiếu khảo sát theo NCC',
        permissions: canRead,
        request: { query: SurveyListQuerySchema },
        response: { status: 200, schema: z.array(z.any()) },
        handler: ({ query }: HandlerInput<undefined, typeof SurveyListQuerySchema, undefined>) =>
          s.listBySupplier(query.supplierId),
      }),
      defineRoute({
        method: 'get',
        path: '/surveys/:id',
        summary: 'Chi tiết phiếu khảo sát',
        permissions: canRead,
        request: { params: IdParamSchema },
        response: { status: 200, schema: z.any() },
        handler: ({ params }: HandlerInput<typeof IdParamSchema, undefined, undefined>) => s.get(params.id),
      }),
      defineRoute({
        method: 'post',
        path: '/surveys',
        summary: 'Tạo phiếu khảo sát nháp',
        permissions: canWrite,
        request: { body: SurveyCreateBodySchema },
        response: { status: 201, schema: z.any() },
        handler: ({ body, user }: HandlerInput<undefined, undefined, typeof SurveyCreateBodySchema>) =>
          s.create(user.id, body),
      }),
      defineRoute({
        method: 'patch',
        path: '/surveys/:id',
        summary: 'Cập nhật phiếu khảo sát nháp',
        permissions: canWrite,
        request: { params: IdParamSchema, body: SurveyUpdateBodySchema },
        response: { status: 200, schema: z.any() },
        handler: ({ params, body, user }: HandlerInput<typeof IdParamSchema, undefined, typeof SurveyUpdateBodySchema>) =>
          s.update(user.id, params.id, body),
      }),
      defineRoute({
        method: 'post',
        path: '/surveys/:id/submit',
        summary: 'Nộp phiếu khảo sát',
        permissions: canWrite,
        request: { params: IdParamSchema },
        response: { status: 200, schema: z.any() },
        handler: ({ params, user }: HandlerInput<typeof IdParamSchema, undefined, undefined>) =>
          s.submit(user.id, params.id),
      }),
      defineRoute({
        method: 'post',
        path: '/surveys/:id/review',
        summary: 'Nhận xét phiếu khảo sát đã nộp',
        permissions: canWrite,
        request: { params: IdParamSchema, body: SurveyReviewBodySchema },
        response: { status: 200, schema: z.any() },
        handler: ({ params, body, user }: HandlerInput<typeof IdParamSchema, undefined, typeof SurveyReviewBodySchema>) =>
          s.review(user.id, params.id, body.comment),
      }),
    ];
  },
};
