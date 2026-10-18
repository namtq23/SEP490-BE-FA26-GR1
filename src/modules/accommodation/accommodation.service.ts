import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { toPage } from '../../shared/http/pagination.js';
import type { SuppliersRepository } from '../suppliers/suppliers.repository.js';
import type { AccommodationRepository } from './accommodation.repository.js';
import type {
  CreateHotelBody,
  CreateRoomTypeBody,
  HotelListQuery,
  UpdateHotelBody,
  UpdateRoomTypeBody,
} from './accommodation.schemas.js';

export interface AccommodationServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: AccommodationRepository;
  suppliers: Pick<SuppliersRepository, 'findById'>;
}

export function createAccommodationService(deps: AccommodationServiceDeps) {
  const { db, runInTx, repo } = deps;

  async function requireAccommodationSupplier(executor: Executor, supplierId: number) {
    const supplier = await deps.suppliers.findById(executor, supplierId);
    if (!supplier) throw new NotFoundError('nhà cung cấp', supplierId);
    if (supplier.serviceCategory !== 'ACCOMMODATION') {
      throw new BusinessRuleError(
        `Nhà cung cấp ${supplier.code} thuộc loại ${supplier.serviceCategory}, không phải ACCOMMODATION`,
      );
    }
    return supplier;
  }

  async function requireHotel(executor: Executor, id: number) {
    const hotel = await repo.findHotel(executor, id);
    if (!hotel) throw new NotFoundError('khách sạn', id);
    return hotel;
  }

  return {
    async listHotels(supplierId: number) {
      await requireAccommodationSupplier(db, supplierId);
      return repo.listHotels(db, supplierId);
    },

    async getHotel(id: number) {
      const hotel = await requireHotel(db, id);
      return { ...hotel, roomTypes: await repo.listRoomTypes(db, id) };
    },

    createHotel: (actorId: number, supplierId: number, input: CreateHotelBody) =>
      runInTx(actorId, async (trx) => {
        await requireAccommodationSupplier(trx, supplierId);
        return repo.insertHotel(trx, { ...input, supplierId });
      }),

    updateHotel: (actorId: number, id: number, input: UpdateHotelBody) =>
      runInTx(actorId, async (trx) => {
        const row = await repo.updateHotel(trx, id, input);
        if (!row) throw new NotFoundError('khách sạn', id);
        return row;
      }),

    async listRoomTypes(hotelId: number) {
      await requireHotel(db, hotelId);
      return repo.listRoomTypes(db, hotelId);
    },

    createRoomType: (actorId: number, hotelId: number, input: CreateRoomTypeBody) =>
      runInTx(actorId, async (trx) => {
        await requireHotel(trx, hotelId);
        return repo.insertRoomType(trx, { ...input, hotelId });
      }),

    updateRoomType: (actorId: number, id: number, input: UpdateRoomTypeBody) =>
      runInTx(actorId, async (trx) => {
        const row = await repo.updateRoomType(trx, id, input);
        if (!row) throw new NotFoundError('hạng phòng', id);
        return row;
      }),

    /** BE-ACC-08: tra cứu khách sạn toàn hệ thống (phân trang, tìm tên/địa chỉ). */
    async searchHotels(query: HotelListQuery) {
      const { rows, total } = await repo.searchHotels(db, query);
      return toPage(rows, total, query);
    },

    /** BE-ACC-09: chi tiết hạng phòng kèm khách sạn và NCC. */
    async getRoomType(id: number) {
      const r = await repo.findRoomTypeDetail(db, id);
      if (!r) throw new NotFoundError('hạng phòng', id);
      return {
        id: r.id,
        hotelId: r.hotelId,
        name: r.name,
        maxOccupancy: r.maxOccupancy,
        bedType: r.bedType,
        isRoh: r.isRoh,
        hotel: { id: r.hotelId, name: r.hotelName, starRating: r.hotelStarRating },
        supplier: { id: r.supplierId, code: r.supplierCode, name: r.supplierName, status: r.supplierStatus },
      };
    },

    /** BE-ACC-10: xoá khách sạn chưa có hạng phòng (không cascade). */
    deleteHotel: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        await requireHotel(trx, id);
        const roomTypeCount = await repo.countRoomTypes(trx, id);
        if (roomTypeCount > 0)
          throw new ConflictError(`Khách sạn còn ${roomTypeCount} hạng phòng — xoá hạng phòng trước`, {
            roomTypeCount,
          });
        await repo.deleteHotel(trx, id);
      }),

    /** BE-ACC-11: xoá hạng phòng chưa có giá, chưa dùng trong tour / dịch vụ đoàn. */
    deleteRoomType: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        if (!(await repo.findRoomTypeDetail(trx, id))) throw new NotFoundError('hạng phòng', id);
        const usage = await repo.countRoomTypeUsage(trx, id);
        if (usage.servicePriceCount + usage.tourItemCount + usage.tourGroupServiceCount > 0)
          throw new ConflictError('Hạng phòng đã có giá hoặc đang được dùng — không xoá được', usage);
        await repo.deleteRoomType(trx, id);
      }),
  };
}

export type AccommodationService = ReturnType<typeof createAccommodationService>;
