import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { API_PREFIX, type AppModule } from '../module.js';
import { pricesRepository } from '../prices/prices.repository.js';
import { quotationItemRoutes } from './quotation-items.routes.js';
import { quotationPriceAdviceRoutes } from './quotation-price-advice.routes.js';
import { createQuotationPriceAdviceService } from './quotation-price-advice.service.js';
import { quotationPricingRoutes } from './quotation-pricing.routes.js';
import { createQuotationPricingService } from './quotation-pricing.service.js';
import { quotationSendCheckRoutes } from './quotation-send-check.routes.js';
import { quotationApprovalRoutes } from './quotation-approval.routes.js';
import { quotationApprovalRepository } from './quotation-approval.repository.js';
import { createQuotationApprovalService } from './quotation-approval.service.js';
import { notificationsRepository } from '../notifications/notifications.repository.js';
import { quotationEmailRoutes } from './quotation-email.routes.js';
import { quotationEmailRepository } from './quotation-email.repository.js';
import { createQuotationEmailService } from './quotation-email.service.js';
import { createMailer } from '../../shared/mailer.js';
import { createSendCheckService } from './quotation-send-check.service.js';
import { quotationItemsRepository } from './quotation-items.repository.js';
import { quotationVersioningRepository } from './quotation-versioning.repository.js';
import { createQuotationItemsService } from './quotation-items.service.js';
import { createQuotationsController } from './quotations.controller.js';
import { quotationsRepository } from './quotations.repository.js';
import * as S from './quotations.schemas.js';
import { createQuotationsService } from './quotations.service.js';
import { guardQuotationVisibility } from './quotation-access.js';
import { quotationCollaboratorsRepository } from './quotation-collaborators.repository.js';
import { quotationCollaboratorRoutes } from './quotation-collaborators.routes.js';
import { createQuotationCollaboratorsService } from './quotation-collaborators.service.js';

const canRead = [Permission.QuotationView, Permission.QuotationManage];
const canWrite = [Permission.QuotationManage];
const byId = { params: IdParamSchema };
const detail = { status: 200 as const, schema: S.QuotationDetailSchema };

export const quotationsModule: AppModule = {
  tag: {
    name: 'Quotations',
    description:
      'Báo giá tour: header, dòng, phương án, vòng đời (gửi/xác nhận/huỷ), phiên bản, dự toán. Duyệt tùy chọn: Sale không có quyền quotation.send_direct phải gửi duyệt, Trưởng BP Thị trường duyệt rồi Sale mới gửi khách.',
  },
  basePath: API_PREFIX,
  routes: (ctx) => {
    const repos = { quotations: quotationsRepository, items: quotationItemsRepository };
    const base = { db: ctx.db, runInTx: ctx.runInTx, ...repos };
    const pricing = createQuotationPricingService(base);
    const sendCheck = createSendCheckService({ ...base, pricing });
    const c = createQuotationsController(
      createQuotationsService({
        ...base,
        versioning: quotationVersioningRepository,
        aitEnabled: ctx.env.AIT_ENABLED,
      }),
      createQuotationItemsService({ ...base, prices: pricesRepository }),
    );
    const collaborators = createQuotationCollaboratorsService({
      ...base,
      collaborators: quotationCollaboratorsRepository,
    });
    return guardQuotationVisibility(ctx.db, [
      ...quotationCollaboratorRoutes(collaborators),
      defineRoute({
        method: 'get',
        path: '/quotations',
        summary: 'Danh sách báo giá (lọc trạng thái, đối tác, khoảng ngày đi, người tạo)',
        permissions: canRead,
        request: { query: S.QuotationListQuerySchema },
        response: { status: 200, schema: S.QuotationPageSchema },
        handler: c.list,
      }),
      defineRoute({
        method: 'get',
        path: '/quotations/:id',
        summary: 'Chi tiết báo giá',
        permissions: canRead,
        request: byId,
        response: detail,
        handler: c.get,
      }),
      defineRoute({
        method: 'post',
        path: '/quotations',
        summary: 'Tạo báo giá (header, trạng thái DRAFT)',
        permissions: canWrite,
        request: { body: S.CreateQuotationBodySchema },
        response: { status: 201, schema: S.QuotationDetailSchema },
        handler: c.create,
      }),
      defineRoute({
        method: 'patch',
        path: '/quotations/:id',
        summary: 'Sửa header (chỉ bản DRAFT/READY chưa gửi)',
        permissions: canWrite,
        request: { ...byId, body: S.UpdateQuotationBodySchema },
        response: detail,
        handler: c.update,
      }),
      ...quotationItemRoutes(c),
      ...quotationPricingRoutes(pricing),
      ...quotationPriceAdviceRoutes(createQuotationPriceAdviceService(base)),
      ...quotationSendCheckRoutes(sendCheck),
      ...quotationApprovalRoutes(
        createQuotationApprovalService({
          ...base,
          approvals: quotationApprovalRepository,
          sendCheck,
          notify: notificationsRepository.insertScanned,
        }),
      ),
      ...quotationEmailRoutes(
        createQuotationEmailService({
          ...base,
          mailer: createMailer(ctx.env, ctx.logger),
          emails: quotationEmailRepository,
          smtpConfigured: !!(ctx.env.SMTP_HOST && ctx.env.SMTP_USER && ctx.env.SMTP_PASS),
        }),
      ),
      defineRoute({
        method: 'post',
        path: '/quotations/:id/send',
        summary: 'Gửi báo giá (send_quotation: kiểm tra + lưu bản gửi khách)',
        permissions: canWrite,
        request: byId,
        response: detail,
        handler: c.send,
      }),
      defineRoute({
        method: 'post',
        path: '/quotations/:id/review',
        summary: 'UC-Q07: đối tác đang xem xét bản gửi (chỉ từ SENT)',
        permissions: canWrite,
        request: { ...byId, body: S.ReviewQuotationBodySchema },
        response: detail,
        handler: c.review,
      }),
      defineRoute({
        method: 'post',
        path: '/quotations/:id/confirm',
        summary: 'Xác nhận báo giá đã gửi (confirm_quotation)',
        permissions: canWrite,
        request: byId,
        response: detail,
        handler: c.confirm,
      }),
      defineRoute({
        method: 'delete',
        path: '/quotations/:id',
        summary: 'Xoá báo giá nháp (DRAFT/READY chưa gửi; xoá mềm; chỉ người tạo)',
        permissions: canWrite,
        request: byId,
        response: { status: 204 },
        handler: c.remove,
      }),
      defineRoute({
        method: 'post',
        path: '/quotations/:id/cancel',
        summary: 'Huỷ báo giá đã gửi, chưa xác nhận (cancel_quotation). Đã xác nhận thì huỷ đoàn.',
        permissions: canWrite,
        request: { ...byId, body: S.CancelQuotationBodySchema },
        response: detail,
        handler: c.cancel,
      }),
      defineRoute({
        method: 'get',
        path: '/quotations/:id/versions',
        summary: 'Lịch sử phiên bản và bản đang áp dụng của cùng mã báo giá',
        permissions: canRead,
        request: byId,
        response: { status: 200, schema: S.QuotationHistorySchema },
        handler: c.history,
      }),
      defineRoute({
        method: 'get',
        path: '/quotations/:id/status-history',
        summary: 'Lịch sử đổi trạng thái kèm lý do (mới nhất trước)',
        permissions: canRead,
        request: byId,
        response: { status: 200, schema: z.array(S.QuotationStatusEventSchema) },
        handler: c.statusHistory,
      }),
      defineRoute({
        method: 'post',
        path: '/quotations/:id/apply',
        summary: 'Chọn phiên bản đã xác nhận làm bản đang áp dụng, không tạo bản sao',
        permissions: canWrite,
        request: byId,
        response: detail,
        handler: c.applyVersion,
      }),
      defineRoute({
        method: 'post',
        path: '/quotations/:id/versions',
        summary: 'Tạo phiên bản mới (version+1, DRAFT) sao chép toàn bộ dòng/phương án/điều khoản/bậc khách',
        permissions: canWrite,
        request: { ...byId, body: S.CreateVersionBodySchema },
        response: { status: 201, schema: S.QuotationDetailSchema },
        handler: c.createVersion,
      }),
      defineRoute({
        method: 'post',
        path: '/quotations/:id/duplicate',
        summary:
          'Nhân bản thành báo giá mới (mã mới, v1, DRAFT) cho đoàn khác; sao chép dòng/phương án/điều khoản/bậc khách. Chỉ người tạo',
        permissions: canWrite,
        request: byId,
        response: { status: 201, schema: S.QuotationDetailSchema },
        handler: c.duplicate,
      }),
      defineRoute({
        method: 'post',
        path: '/quotations/:id/cost-estimates',
        summary: 'Sinh dự toán từ phương án đang chọn (generate_cost_estimate) — báo giá bị khoá sau đó',
        permissions: canWrite,
        request: { ...byId, body: S.CreateCostEstimateBodySchema },
        response: { status: 201, schema: S.CostEstimateSummarySchema },
        handler: c.generateCostEstimate,
      }),
      defineRoute({
        method: 'get',
        path: '/quotations/:id/cost-estimates',
        summary: 'Danh sách dự toán của báo giá',
        permissions: canRead,
        request: byId,
        response: { status: 200, schema: z.array(S.CostEstimateSummarySchema) },
        handler: c.listCostEstimates,
      }),
      defineRoute({
        method: 'get',
        path: '/quotations/:id/snapshot',
        summary: 'Bản gửi khách (không có giá vốn); bản xem trước nếu chưa gửi',
        permissions: canRead,
        request: byId,
        response: { status: 200, schema: S.SnapshotResponseSchema },
        handler: c.snapshot,
      }),
    ]);
  },
};
