import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import type { AppContext } from '../../app-context.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { createContractsController } from './contracts.controller.js';
import { contractsRepository } from './contracts.repository.js';
import * as S from './contracts.schemas.js';
import { createContractsService } from './contracts.service.js';

const canRead = [Permission.PriceView, Permission.PriceManage];
const canWrite = [Permission.PriceManage];
const byId = { params: IdParamSchema };

/** Hợp đồng giá + phụ lục (BE-PRC-01…09) — gắn vào module prices. */
export function contractRoutes(ctx: Pick<AppContext, 'db' | 'runInTx'>) {
  const c = createContractsController(
    createContractsService({ db: ctx.db, runInTx: ctx.runInTx, repo: contractsRepository }),
  );
  return [
    defineRoute({
      method: 'get',
      path: '/prices/contracts',
      summary: 'Danh sách hợp đồng giá (trạng thái hiệu lực, sắp hết hạn, số phụ lục/giá)',
      permissions: canRead,
      request: { query: S.ContractListQuerySchema },
      response: { status: 200, schema: S.ContractPageSchema },
      handler: c.listContracts,
    }),
    // Khai báo trước /prices/contracts/:id để các path chữ không bị hiểu là id.
    defineRoute({
      method: 'get',
      path: '/prices/contracts/next-number',
      summary: 'Gợi ý số HĐ kế tiếp theo quy ước <mã NCC>-<năm>-<NN>',
      permissions: canRead,
      request: { query: S.NextContractNumberQuerySchema },
      response: { status: 200, schema: S.NextContractNumberSchema },
      handler: c.nextContractNumber,
    }),
    defineRoute({
      method: 'get',
      path: '/prices/contracts/number-availability',
      summary: 'Kiểm tra số HĐ còn trống trong phạm vi nhà cung cấp',
      permissions: canRead,
      request: { query: S.ContractNumberAvailabilityQuerySchema },
      response: { status: 200, schema: S.ContractNumberAvailabilitySchema },
      handler: c.contractNumberAvailability,
    }),
    defineRoute({
      method: 'get',
      path: '/prices/contracts/:id',
      summary: 'Chi tiết hợp đồng kèm NCC, phụ lục và số giá đang dùng/đã ẩn',
      permissions: canRead,
      request: byId,
      response: { status: 200, schema: S.ContractDetailSchema },
      handler: c.getContract,
    }),
    defineRoute({
      method: 'post',
      path: '/prices/contracts',
      summary: 'Tạo hợp đồng giá (recordedBy = người đăng nhập)',
      permissions: canWrite,
      request: { body: S.CreateContractBodySchema },
      response: { status: 201, schema: S.ContractSchema },
      handler: c.createContract,
    }),
    defineRoute({
      method: 'patch',
      path: '/prices/contracts/:id',
      summary: 'Sửa hợp đồng (không thu hẹp khi còn giá hoặc phụ lục nằm ngoài)',
      permissions: canWrite,
      request: { ...byId, body: S.UpdateContractBodySchema },
      response: { status: 200, schema: S.ContractSchema },
      handler: c.updateContract,
    }),
    defineRoute({
      method: 'delete',
      path: '/prices/contracts/:id',
      summary: 'Xoá hợp đồng nhập nhầm (chưa có phụ lục, chưa có giá) — 409 kèm số lượng',
      permissions: canWrite,
      request: byId,
      response: { status: 204 },
      handler: c.deleteContract,
    }),
    defineRoute({
      method: 'get',
      path: '/prices/contracts/:id/addenda',
      summary: 'Phụ lục của hợp đồng (trạng thái, số giá gắn phụ lục)',
      permissions: canRead,
      request: byId,
      response: { status: 200, schema: z.array(S.AddendumListItemSchema) },
      handler: c.listAddenda,
    }),
    defineRoute({
      method: 'post',
      path: '/prices/contracts/:id/addenda',
      summary: 'Tạo phụ lục (hiệu lực phải nằm trong hợp đồng)',
      permissions: canWrite,
      request: { ...byId, body: S.CreateAddendumBodySchema },
      response: { status: 201, schema: S.AddendumSchema },
      handler: c.createAddendum,
    }),
    defineRoute({
      method: 'patch',
      path: '/prices/addenda/:id',
      summary: 'Sửa phụ lục (không thu hẹp khi còn giá ngoài; không vượt hợp đồng)',
      permissions: canWrite,
      request: { ...byId, body: S.UpdateAddendumBodySchema },
      response: { status: 200, schema: S.AddendumSchema },
      handler: c.updateAddendum,
    }),
    defineRoute({
      method: 'delete',
      path: '/prices/addenda/:id',
      summary: 'Xoá phụ lục chưa có giá — 409 kèm số giá',
      permissions: canWrite,
      request: byId,
      response: { status: 204 },
      handler: c.deleteAddendum,
    }),
  ];
}
