import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { API_PREFIX, type AppModule } from '../module.js';
import { suppliersRepository } from '../suppliers/suppliers.repository.js';
import { createAccommodationController } from './accommodation.controller.js';
import { accommodationRepository } from './accommodation.repository.js';
import * as S from './accommodation.schemas.js';
import { createAccommodationService } from './accommodation.service.js';

const canRead = [Permission.SupplierView, Permission.SupplierManage];
const canWrite = [Permission.SupplierManage];
const byId = { params: IdParamSchema };

export const accommodationModule: AppModule = {
  tag: {
    name: 'Accommodation',
    description: 'Dịch vụ lưu trú: khách sạn và hạng phòng của NCC loại ACCOMMODATION',
  },
  basePath: API_PREFIX,
  routes: (ctx) => {
    const c = createAccommodationController(
      createAccommodationService({
        db: ctx.db,
        runInTx: ctx.runInTx,
        repo: accommodationRepository,
        suppliers: suppliersRepository,
      }),
    );
    return [
      defineRoute({
        method: 'get',
        path: '/hotels',
        summary:
          'Tra cứu khách sạn toàn hệ thống (phân trang; lọc NCC, hạng sao, hạng tương đương, trạng thái NCC)',
        permissions: canRead,
        request: { query: S.HotelListQuerySchema },
        response: { status: 200, schema: S.HotelPageSchema },
        handler: c.searchHotels,
      }),
      defineRoute({
        method: 'delete',
        path: '/hotels/:id',
        summary: 'Xoá khách sạn chưa có hạng phòng (409 kèm roomTypeCount)',
        permissions: canWrite,
        request: byId,
        response: { status: 204 },
        handler: c.deleteHotel,
      }),
      defineRoute({
        method: 'get',
        path: '/room-types/:id',
        summary: 'Chi tiết hạng phòng kèm khách sạn và NCC',
        permissions: canRead,
        request: byId,
        response: { status: 200, schema: S.RoomTypeDetailSchema },
        handler: c.getRoomType,
      }),
      defineRoute({
        method: 'delete',
        path: '/room-types/:id',
        summary: 'Xoá hạng phòng chưa có giá / chưa dùng (409 kèm số chỗ đang dùng)',
        permissions: canWrite,
        request: byId,
        response: { status: 204 },
        handler: c.deleteRoomType,
      }),
      defineRoute({
        method: 'get',
        path: '/suppliers/:id/hotels',
        summary: 'Khách sạn của NCC lưu trú',
        permissions: canRead,
        request: byId,
        response: { status: 200, schema: z.array(S.HotelSchema) },
        handler: c.listHotels,
      }),
      defineRoute({
        method: 'post',
        path: '/suppliers/:id/hotels',
        summary: 'Thêm khách sạn cho NCC (NCC phải thuộc loại ACCOMMODATION)',
        permissions: canWrite,
        request: { ...byId, body: S.CreateHotelBodySchema },
        response: { status: 201, schema: S.HotelSchema },
        handler: c.createHotel,
      }),
      defineRoute({
        method: 'get',
        path: '/hotels/:id',
        summary: 'Chi tiết khách sạn kèm hạng phòng',
        permissions: canRead,
        request: byId,
        response: { status: 200, schema: S.HotelDetailSchema },
        handler: c.getHotel,
      }),
      defineRoute({
        method: 'patch',
        path: '/hotels/:id',
        summary: 'Sửa khách sạn',
        permissions: canWrite,
        request: { ...byId, body: S.UpdateHotelBodySchema },
        response: { status: 200, schema: S.HotelSchema },
        handler: c.updateHotel,
      }),
      defineRoute({
        method: 'get',
        path: '/hotels/:id/room-types',
        summary: 'Hạng phòng của khách sạn',
        permissions: canRead,
        request: byId,
        response: { status: 200, schema: z.array(S.RoomTypeSchema) },
        handler: c.listRoomTypes,
      }),
      defineRoute({
        method: 'post',
        path: '/hotels/:id/room-types',
        summary: 'Thêm hạng phòng',
        permissions: canWrite,
        request: { ...byId, body: S.CreateRoomTypeBodySchema },
        response: { status: 201, schema: S.RoomTypeSchema },
        handler: c.createRoomType,
      }),
      defineRoute({
        method: 'patch',
        path: '/room-types/:id',
        summary: 'Sửa hạng phòng',
        permissions: canWrite,
        request: { ...byId, body: S.UpdateRoomTypeBodySchema },
        response: { status: 200, schema: S.RoomTypeSchema },
        handler: c.updateRoomType,
      }),
    ];
  },
};
