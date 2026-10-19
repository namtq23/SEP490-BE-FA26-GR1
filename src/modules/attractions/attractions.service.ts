import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { countTourGroupServices } from '../../shared/db/usage.repository.js';
import { ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { toPage } from '../../shared/http/pagination.js';
import { requireSupplierOfCategory } from '../suppliers/supplier-category.js';
import type { SuppliersRepository } from '../suppliers/suppliers.repository.js';
import type { AttractionsRepository } from './attractions.repository.js';
import type {
  AttractionListQuery,
  CreateAttractionBody,
  CreateTicketTypeBody,
  UpdateAttractionBody,
  UpdateTicketTypeBody,
} from './attractions.schemas.js';

export interface AttractionsServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: AttractionsRepository;
  suppliers: Pick<SuppliersRepository, 'findById'>;
}

/** Điểm tham quan + loại vé của NCC loại ATTRACTION (BE-ATT-01…11). */
export function createAttractionsService(deps: AttractionsServiceDeps) {
  const { db, runInTx, repo } = deps;

  const requireAttractionSupplier = (executor: Executor, supplierId: number) =>
    requireSupplierOfCategory(deps.suppliers, executor, supplierId, 'ATTRACTION');

  async function requireAttraction(executor: Executor, id: number) {
    const row = await repo.findAttraction(executor, id);
    if (!row) throw new NotFoundError('điểm tham quan', id);
    return row;
  }

  async function requireTicket(executor: Executor, id: number) {
    const row = await repo.findTicket(executor, id);
    if (!row) throw new NotFoundError('loại vé', id);
    return row;
  }

  /** Bỏ các cột join khi trả TicketType phẳng. */
  const ticketOut = (t: Awaited<ReturnType<typeof requireTicket>>) => {
    const {
      attractionName: _an,
      attractionStatus: _as,
      supplierId: _si,
      supplierCode: _sc,
      supplierName: _sn,
      ...rest
    } = t;
    return rest;
  };

  return {
    async listBySupplier(supplierId: number) {
      await requireAttractionSupplier(db, supplierId);
      return repo.listBySupplier(db, supplierId);
    },

    createAttraction: (actorId: number, supplierId: number, input: CreateAttractionBody) =>
      runInTx(actorId, async (trx) => {
        await requireAttractionSupplier(trx, supplierId);
        const { id } = await repo.insertAttraction(trx, { ...input, supplierId });
        return requireAttraction(trx, id);
      }),

    async search(query: AttractionListQuery) {
      const { rows, total } = await repo.search(db, query);
      return toPage(rows, total, query);
    },

    async getAttraction(id: number) {
      const a = await requireAttraction(db, id);
      const [supplier, ticketTypes] = await Promise.all([
        repo.findSupplier(db, a.supplierId),
        repo.listTickets(db, id),
      ]);
      return { ...a, supplier, ticketTypes };
    },

    updateAttraction: (actorId: number, id: number, input: UpdateAttractionBody) =>
      runInTx(actorId, async (trx) => {
        await requireAttraction(trx, id);
        await repo.updateAttraction(trx, id, input);
        return requireAttraction(trx, id);
      }),

    deleteAttraction: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        await requireAttraction(trx, id);
        const ticketTypes = await repo.countTickets(trx, id);
        if (ticketTypes > 0)
          throw new ConflictError('Điểm tham quan còn loại vé — không xoá được', { ticketTypes });
        await repo.deleteAttraction(trx, id);
      }),

    async listTickets(attractionId: number) {
      await requireAttraction(db, attractionId);
      return repo.listTickets(db, attractionId);
    },

    createTicket: (actorId: number, attractionId: number, input: CreateTicketTypeBody) =>
      runInTx(actorId, async (trx) => {
        await requireAttraction(trx, attractionId);
        const { id } = await repo.insertTicket(trx, { ...input, attractionId });
        return ticketOut(await requireTicket(trx, id));
      }),

    async getTicket(id: number) {
      const t = await requireTicket(db, id);
      return {
        ...ticketOut(t),
        attraction: { id: t.attractionId, name: t.attractionName, status: t.attractionStatus },
        supplier: { id: t.supplierId, code: t.supplierCode, name: t.supplierName },
      };
    },

    updateTicket: (actorId: number, id: number, input: UpdateTicketTypeBody) =>
      runInTx(actorId, async (trx) => {
        await requireTicket(trx, id);
        await repo.updateTicket(trx, id, input);
        return ticketOut(await requireTicket(trx, id));
      }),

    /** BE-ATT-11: chỉ xoá vé chưa có giá (kể cả đã ẩn), chưa dùng trong tour / dịch vụ đoàn. */
    deleteTicket: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        await requireTicket(trx, id);
        const usage = {
          ...(await repo.ticketUsage(trx, id)),
          tourGroupServices: await countTourGroupServices(trx, 'ticket_type_id', id),
        };
        if (usage.servicePrices + usage.tourItems + usage.tourGroupServices > 0)
          throw new ConflictError('Loại vé đã có giá hoặc đang được dùng — ẩn giá thay vì xoá', usage);
        await repo.deleteTicket(trx, id);
      }),
  };
}

export type AttractionsService = ReturnType<typeof createAttractionsService>;
