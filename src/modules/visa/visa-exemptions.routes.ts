import type { AppContext } from '../../app-context.js';
import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { visaExemptionsRepository } from './visa-exemptions.repository.js';
import * as S from './visa-exemptions.schemas.js';
import { createVisaExemptionsService } from './visa-exemptions.service.js';

const canRead = [
  Permission.CatalogView,
  Permission.CatalogManage,
  Permission.QuotationManage,
  Permission.QuotationView,
];
const canWrite = [Permission.CatalogManage];

/** Khu vực miễn visa (vd sổ thông hành từ Trung Quốc) + gợi ý "lịch trình này có cần visa không". */
export function visaExemptionRoutes(ctx: Pick<AppContext, 'db' | 'runInTx'>) {
  const service = createVisaExemptionsService({
    db: ctx.db,
    runInTx: ctx.runInTx,
    repo: visaExemptionsRepository,
  });
  const P = '/catalog/visa-exemptions';
  return [
    defineRoute({
      method: 'get',
      path: P,
      summary: 'Khu vực miễn visa theo quốc tịch khách (ẩn các dòng đã ngừng dùng nếu không bật includeDisabled)',
      permissions: canRead,
      request: { query: S.VisaExemptionListQuerySchema },
      response: { status: 200, schema: z.array(S.VisaExemptionSchema) },
      handler: ({ query }) => service.list(query),
    }),
    defineRoute({
      method: 'post',
      path: P,
      summary: 'Thêm khu vực miễn visa (khu vực + quốc tịch + loại giấy tờ là duy nhất)',
      permissions: canWrite,
      request: { body: S.CreateVisaExemptionBodySchema },
      response: { status: 201, schema: S.VisaExemptionSchema },
      handler: ({ user, body }) => service.create(user.id, body),
    }),
    defineRoute({
      method: 'patch',
      path: `${P}/:id`,
      summary: 'Sửa khu vực miễn visa (loại giấy tờ, số ngày, ghi chú, ngừng dùng)',
      permissions: canWrite,
      request: { params: IdParamSchema, body: S.UpdateVisaExemptionBodySchema },
      response: { status: 200, schema: S.VisaExemptionSchema },
      handler: ({ user, params, body }) => service.update(user.id, params.id, body),
    }),
    defineRoute({
      method: 'delete',
      path: `${P}/:id`,
      summary: 'Xoá khu vực miễn visa',
      permissions: canWrite,
      request: { params: IdParamSchema },
      response: { status: 204 },
      handler: async ({ user, params }) => {
        await service.remove(user.id, params.id);
      },
    }),
    defineRoute({
      method: 'get',
      path: '/visa/requirements',
      summary: 'Lịch trình (các khu vực) của khách quốc tịch này có cần visa không — chỉ gợi ý',
      permissions: canRead,
      request: { query: S.VisaRequirementsQuerySchema },
      response: { status: 200, schema: S.VisaRequirementsSchema },
      handler: ({ query }) => service.requirements(query.nationalityCountryId, query.areaIds),
    }),
  ];
}
