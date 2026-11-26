import { sql } from 'kysely';
import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { NotFoundError } from '../../shared/errors/index.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { API_PREFIX, type AppModule } from '../module.js';
import { createSuppliersController } from './suppliers.controller.js';
import { suppliersRepository } from './suppliers.repository.js';
import * as S from './suppliers.schemas.js';
import { createSuppliersService } from './suppliers.service.js';
import { createSupplierScope } from './supplier-scope.js';

const canRead = [Permission.SupplierView, Permission.SupplierManage];
const canWrite = [Permission.SupplierManage];
const byId = { params: IdParamSchema };
const ServiceItemParamsSchema = z.object({
  type: z.enum(['hotel', 'vehicle', 'restaurant', 'attraction', 'visa']),
  id: z.coerce.number().int().positive(),
});
const ServiceItemStatusSchema = z.object({
  id: z.number().int(),
  type: z.enum(['hotel', 'vehicle', 'restaurant', 'attraction', 'visa']),
  isActive: z.boolean(),
});
const SERVICE_ITEM_TABLES: Record<z.infer<typeof ServiceItemParamsSchema>['type'], string> = {
  hotel: 'room_type',
  vehicle: 'vehicle_route',
  restaurant: 'menu_package',
  attraction: 'ticket_type',
  visa: 'visa_service',
};

export const suppliersModule: AppModule = {
  tag: { name: 'Suppliers', description: 'Nhà cung cấp (5 loại dịch vụ) và người liên hệ' },
  basePath: API_PREFIX,
  routes: (ctx) => {
    const c = createSuppliersController(
      createSuppliersService({
        db: ctx.db,
        runInTx: ctx.runInTx,
        repo: suppliersRepository,
        assertScope: createSupplierScope(ctx.db),
      }),
    );
    return [
      defineRoute({
        method: 'get',
        path: '/suppliers',
        summary: 'Danh sách NCC (lọc loại dịch vụ, trạng thái, từ khoá; phân trang)',
        permissions: canRead,
        request: { query: S.SupplierListQuerySchema },
        response: { status: 200, schema: S.SupplierPageSchema },
        handler: c.list,
      }),
      // Khai báo trước /suppliers/:id để "code-availability" không bị hiểu là id.
      defineRoute({
        method: 'get',
        path: '/suppliers/code-availability',
        summary: 'Kiểm tra mã NCC còn trống (form NCC kiểm tra khi gõ)',
        permissions: canRead,
        request: { query: S.CodeAvailabilityQuerySchema },
        response: { status: 200, schema: S.CodeAvailabilitySchema },
        handler: c.codeAvailability,
      }),
      defineRoute({
        method: 'get',
        path: '/suppliers/:id',
        summary: 'Chi tiết NCC kèm liên hệ',
        permissions: canRead,
        request: byId,
        response: { status: 200, schema: S.SupplierDetailSchema },
        handler: c.get,
      }),
      defineRoute({
        method: 'post',
        path: '/suppliers',
        summary: 'Tạo NCC (kèm liên hệ tuỳ chọn, cùng transaction)',
        permissions: canWrite,
        request: { body: S.CreateSupplierBodySchema },
        response: { status: 201, schema: S.SupplierDetailSchema },
        handler: c.create,
      }),
      defineRoute({
        method: 'patch',
        path: '/suppliers/:id',
        summary: 'Sửa NCC (không đổi được loại dịch vụ)',
        permissions: canWrite,
        request: { ...byId, body: S.UpdateSupplierBodySchema },
        response: { status: 200, schema: S.SupplierSchema },
        handler: c.update,
      }),
      defineRoute({
        method: 'post',
        path: '/suppliers/:id/deactivate',
        summary: 'Ngừng dùng NCC (ẩn giá khỏi kho giá). Quản lý / Nhân viên giá: chỉ NCC bộ phận mình',
        permissions: canWrite,
        request: byId,
        response: { status: 200, schema: S.SupplierSchema },
        handler: c.deactivate,
      }),
      defineRoute({
        method: 'post',
        path: '/suppliers/:id/activate',
        summary: 'Dùng lại NCC. Quản lý / Nhân viên giá: chỉ NCC bộ phận mình',
        permissions: canWrite,
        request: byId,
        response: { status: 200, schema: S.SupplierSchema },
        handler: c.activate,
      }),
      defineRoute({
        method: 'post',
        path: '/suppliers/service-items/:type/:id/deactivate',
        summary: 'Ngưng dùng dịch vụ của NCC (áp dụng cho cả 5 loại NCC)',
        permissions: canWrite,
        request: { params: ServiceItemParamsSchema },
        response: { status: 200, schema: ServiceItemStatusSchema },
        handler: async ({ params }) => {
          const table = sql.table(SERVICE_ITEM_TABLES[params.type]);
          const { rows } = await sql<{ id: number }>`
            UPDATE ${table} SET is_active = FALSE WHERE id = ${params.id} RETURNING id
          `.execute(ctx.db);
          if (!rows.length) throw new NotFoundError('Không tìm thấy dịch vụ.');
          return { id: params.id, type: params.type, isActive: false };
        },
      }),
      defineRoute({
        method: 'post',
        path: '/suppliers/service-items/:type/:id/activate',
        summary: 'Dùng lại dịch vụ của NCC (áp dụng cho cả 5 loại NCC)',
        permissions: canWrite,
        request: { params: ServiceItemParamsSchema },
        response: { status: 200, schema: ServiceItemStatusSchema },
        handler: async ({ params }) => {
          const table = sql.table(SERVICE_ITEM_TABLES[params.type]);
          const { rows } = await sql<{ id: number }>`
            UPDATE ${table} SET is_active = TRUE WHERE id = ${params.id} RETURNING id
          `.execute(ctx.db);
          if (!rows.length) throw new NotFoundError('Không tìm thấy dịch vụ.');
          return { id: params.id, type: params.type, isActive: true };
        },
      }),
      defineRoute({
        method: 'delete',
        path: '/suppliers/:id',
        summary:
          'Xoá NCC chưa có hợp đồng / bảng giá / quy tắc giá (409 nếu đã có — dùng deactivate). Quản lý: chỉ NCC bộ phận mình',
        permissions: [Permission.SupplierDelete],
        request: byId,
        response: { status: 204 },
        handler: c.remove,
      }),
      defineRoute({
        method: 'get',
        path: '/suppliers/:id/contacts',
        summary: 'Danh sách liên hệ của NCC',
        permissions: canRead,
        request: byId,
        response: { status: 200, schema: z.array(S.SupplierContactSchema) },
        handler: c.listContacts,
      }),
      defineRoute({
        method: 'post',
        path: '/suppliers/:id/contacts',
        summary: 'Thêm liên hệ (isPrimary=true sẽ bỏ cờ chính của liên hệ cũ)',
        permissions: canWrite,
        request: { ...byId, body: S.CreateContactBodySchema },
        response: { status: 201, schema: S.SupplierContactSchema },
        handler: c.addContact,
      }),
      defineRoute({
        method: 'put',
        path: '/suppliers/:id/contacts',
        summary: 'Ghi đè toàn bộ liên hệ (có id = sửa, không id = thêm, id cũ vắng = xoá; mảng rỗng xoá hết)',
        permissions: canWrite,
        request: { ...byId, body: S.ReplaceContactsBodySchema },
        response: { status: 200, schema: S.SupplierDetailSchema },
        handler: c.replaceContacts,
      }),
      defineRoute({
        method: 'patch',
        path: '/suppliers/:id/contacts/:contactId',
        summary: 'Sửa liên hệ',
        permissions: canWrite,
        request: { params: S.ContactParamsSchema, body: S.UpdateContactBodySchema },
        response: { status: 200, schema: S.SupplierContactSchema },
        handler: c.updateContact,
      }),
      defineRoute({
        method: 'delete',
        path: '/suppliers/:id/contacts/:contactId',
        summary: 'Xoá liên hệ',
        permissions: canWrite,
        request: { params: S.ContactParamsSchema },
        response: { status: 204 },
        handler: c.removeContact,
      }),
    ];
  },
};
