import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
import type { SuppliersRepository } from '../suppliers/suppliers.repository.js';
import type { AccommodationRepository } from './accommodation.repository.js';
import type {
  CreateHotelBody,
  CreateRoomTypeBody,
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
  };
}

export type AccommodationService = ReturnType<typeof createAccommodationService>;
