import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
import { toPage } from '../../shared/http/pagination.js';
import type { SuppliersRepository } from './suppliers.repository.js';
import type {
  CreateContactBody,
  CreateSupplierBody,
  SupplierListQuery,
  UpdateContactBody,
  UpdateSupplierBody,
} from './suppliers.schemas.js';

export interface SuppliersServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: SuppliersRepository;
}

/** Mỗi NCC tối đa 1 liên hệ chính (index uq_supplier_primary_contact) — báo lỗi rõ trước khi ghi. */
function assertSinglePrimary(contacts: { isPrimary?: boolean }[]) {
  if (contacts.filter((c) => c.isPrimary).length > 1)
    throw new BusinessRuleError('Mỗi nhà cung cấp chỉ có 1 liên hệ chính');
}

/** Cùng thứ tự với listContacts: liên hệ chính trước, rồi theo id. */
const byPrimaryThenId = (a: { isPrimary: boolean; id: number }, b: { isPrimary: boolean; id: number }) =>
  Number(b.isPrimary) - Number(a.isPrimary) || a.id - b.id;

export function createSuppliersService(deps: SuppliersServiceDeps) {
  const { db, runInTx, repo } = deps;

  async function requireSupplier(id: number, executor: Executor = db) {
    const supplier = await repo.findById(executor, id);
    if (!supplier) throw new NotFoundError('nhà cung cấp', id);
    return supplier;
  }

  async function setStatus(actorId: number, id: number, status: 'ACTIVE' | 'INACTIVE') {
    return runInTx(actorId, async (trx) => {
      const row = await repo.update(trx, id, { status });
      if (!row) throw new NotFoundError('nhà cung cấp', id);
      return row;
    });
  }

  return {
    requireSupplier,

    async list(query: SupplierListQuery) {
      const { rows, total } = await repo.list(db, query);
      return toPage(rows, total, query);
    },

    async get(id: number) {
      const supplier = await requireSupplier(id);
      return { ...supplier, contacts: await repo.listContacts(db, id) };
    },

    /** Tạo NCC kèm liên hệ (tuỳ chọn) trong cùng transaction: lỗi liên hệ thì không có NCC mới. */
    async create(actorId: number, { contacts = [], ...input }: CreateSupplierBody) {
      assertSinglePrimary(contacts);
      return runInTx(actorId, async (trx) => {
        const supplier = await repo.insert(trx, input);
        const rows = await repo.insertContacts(
          trx,
          contacts.map((c) => ({ ...c, supplierId: supplier.id })),
        );
        return { ...supplier, contacts: rows.sort(byPrimaryThenId) };
      });
    },

    update: (actorId: number, id: number, input: UpdateSupplierBody) =>
      runInTx(actorId, async (trx) => {
        const row = await repo.update(trx, id, input);
        if (!row) throw new NotFoundError('nhà cung cấp', id);
        return row;
      }),

    /** Ngừng dùng NCC: giá của NCC sẽ không còn trong kho giá (v_price_repository lọc status). */
    deactivate: (actorId: number, id: number) => setStatus(actorId, id, 'INACTIVE'),
    activate: (actorId: number, id: number) => setStatus(actorId, id, 'ACTIVE'),

    // ---- Liên hệ ----
    async listContacts(supplierId: number) {
      await requireSupplier(supplierId);
      return repo.listContacts(db, supplierId);
    },

    addContact: (actorId: number, supplierId: number, input: CreateContactBody) =>
      runInTx(actorId, async (trx) => {
        await requireSupplier(supplierId, trx);
        if (input.isPrimary) await repo.clearPrimaryContact(trx, supplierId);
        return repo.insertContact(trx, { ...input, supplierId });
      }),

    updateContact: (actorId: number, supplierId: number, contactId: number, input: UpdateContactBody) =>
      runInTx(actorId, async (trx) => {
        if (input.isPrimary) await repo.clearPrimaryContact(trx, supplierId, contactId);
        const row = await repo.updateContact(trx, supplierId, contactId, input);
        if (!row) throw new NotFoundError('liên hệ', contactId);
        return row;
      }),

    removeContact: (actorId: number, supplierId: number, contactId: number) =>
      runInTx(actorId, async (trx) => {
        if (!(await repo.deleteContact(trx, supplierId, contactId)))
          throw new NotFoundError('liên hệ', contactId);
      }),
  };
}

export type SuppliersService = ReturnType<typeof createSuppliersService>;
