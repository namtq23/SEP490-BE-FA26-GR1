import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { toPage } from '../../shared/http/pagination.js';
import { defaultListExtras, withListExtras, type ListExtras } from './supplier-list-extras.js';
import type { SuppliersRepository } from './suppliers.repository.js';
import type {
  CreateContactBody,
  CreateSupplierBody,
  ReplaceContactsBody,
  SupplierListQuery,
  UpdateContactBody,
  UpdateSupplierBody,
} from './suppliers.schemas.js';

export interface SuppliersServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: SuppliersRepository;
  /** Truy vấn phụ cho cột Hạng/quy mô, HĐ, Cập nhật của danh sách (mặc định: repository thật). */
  listExtras?: ListExtras;
  /** Kiểm tra NCC thuộc bộ phận người thao tác (xoá, ngừng dùng, dùng lại). Mặc định: không giới hạn (test). */
  assertScope?: (actorId: number, serviceCategory: string) => Promise<void>;
}

const isForeignKeyViolation = (err: unknown) =>
  typeof err === 'object' && err !== null && (err as { code?: string }).code === '23503';

/** Mỗi NCC tối đa 1 liên hệ chính (index uq_supplier_primary_contact) — báo lỗi rõ trước khi ghi. */
function assertSinglePrimary(contacts: { isPrimary?: boolean }[]) {
  if (contacts.filter((c) => c.isPrimary).length > 1)
    throw new BusinessRuleError('Mỗi nhà cung cấp chỉ có 1 liên hệ chính');
}

/** Cùng thứ tự với listContacts: liên hệ chính trước, rồi theo id. */
const byPrimaryThenId = (a: { isPrimary: boolean; id: number }, b: { isPrimary: boolean; id: number }) =>
  Number(b.isPrimary) - Number(a.isPrimary) || a.id - b.id;

export function createSuppliersService(deps: SuppliersServiceDeps) {
  const { db, runInTx, repo, listExtras = defaultListExtras, assertScope = async () => {} } = deps;

  async function requireSupplier(id: number, executor: Executor = db) {
    const supplier = await repo.findById(executor, id);
    if (!supplier) throw new NotFoundError('nhà cung cấp', id);
    return supplier;
  }

  /** Mã trùng → 409 kèm `details` theo đúng dạng lỗi validate (path `code`) để FE báo ngay dưới ô Mã NCC. */
  async function assertCodeFree(executor: Executor, code: string | undefined, exceptId?: number) {
    if (code === undefined || !(await repo.findIdByCode(executor, code, exceptId))) return;
    throw new ConflictError(`Mã NCC ${code} đã tồn tại`, [
      { location: 'body', path: 'code', message: `Mã NCC ${code} đã tồn tại` },
    ]);
  }

  /** Khu vực phải có trong danh mục (Quản trị › Khu vực) — báo theo trường countryId. */
  async function assertCountry(executor: Executor, countryId: number | undefined) {
    if (countryId === undefined || (await repo.countryExists(executor, countryId))) return;
    throw new BusinessRuleError('Khu vực không có trong danh mục', [
      { location: 'body', path: 'countryId', message: 'Khu vực không có trong danh mục — nhờ quản trị thêm' },
    ]);
  }

  /** Vùng miền (NCC vận chuyển) phải có trong danh mục — báo theo trường vehicleRegionId. */
  async function assertVehicleRegion(executor: Executor, vehicleRegionId: number | null | undefined) {
    if (vehicleRegionId === undefined || vehicleRegionId === null) return;
    if (await repo.vehicleRegionExists(executor, vehicleRegionId)) return;
    throw new BusinessRuleError('Vùng miền không có trong danh mục', [
      { location: 'body', path: 'vehicleRegionId', message: 'Vùng miền không có trong danh mục' },
    ]);
  }

  /**
   * Tỉnh/thành phải thuộc quốc gia của NCC. Khi sửa mà đổi quốc gia nhưng không gửi tỉnh mới thì
   * bỏ tỉnh cũ (không còn hợp lệ) thay vì để DB báo lỗi khoá ngoại.
   */
  async function resolveArea(
    executor: Executor,
    countryId: number | null | undefined,
    areaId: number | null | undefined,
    current?: { countryId: number | null; administrativeAreaId: number | null },
  ) {
    const country = countryId ?? current?.countryId ?? null;
    if (areaId === undefined) {
      const kept = current?.administrativeAreaId ?? null;
      if (kept === null || country === null) return undefined;
      return (await repo.areaInCountry(executor, kept, country)) ? undefined : null;
    }
    if (areaId === null) return null;
    if (country !== null && (await repo.areaInCountry(executor, areaId, country))) return areaId;
    throw new BusinessRuleError('Tỉnh/thành không thuộc khu vực (quốc gia) đã chọn', [
      {
        location: 'body',
        path: 'administrativeAreaId',
        message: 'Tỉnh/thành không thuộc quốc gia đã chọn — chọn lại tỉnh/thành',
      },
    ]);
  }

  /** Ngừng dùng / dùng lại: chỉ NCC thuộc bộ phận người thao tác (Quản lý, Nhân viên giá). */
  async function setStatus(actorId: number, id: number, status: 'ACTIVE' | 'INACTIVE') {
    const supplier = await requireSupplier(id);
    await assertScope(actorId, supplier.serviceCategory);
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
      return toPage(await withListExtras(db, rows, listExtras), total, query);
    },

    async get(id: number) {
      const supplier = await requireSupplier(id);
      return { ...supplier, contacts: await repo.listContacts(db, id) };
    },

    /** Tạo NCC kèm liên hệ (tuỳ chọn) trong cùng transaction: lỗi liên hệ thì không có NCC mới. */
    async create(actorId: number, { contacts = [], ...input }: CreateSupplierBody) {
      assertSinglePrimary(contacts);
      return runInTx(actorId, async (trx) => {
        await assertCodeFree(trx, input.code);
        await assertCountry(trx, input.countryId);
        await assertVehicleRegion(trx, input.vehicleRegionId);
        const administrativeAreaId = await resolveArea(trx, input.countryId, input.administrativeAreaId);
        const supplier = (await repo.findById(
          trx,
          (
            await repo.insert(trx, {
              ...input,
              ...(administrativeAreaId != null && { administrativeAreaId }),
            })
          ).id,
        ))!;
        const rows = await repo.insertContacts(
          trx,
          contacts.map((c) => ({ ...c, supplierId: supplier.id })),
        );
        return { ...supplier, contacts: rows.sort(byPrimaryThenId) };
      });
    },

    update: (actorId: number, id: number, input: UpdateSupplierBody) =>
      runInTx(actorId, async (trx) => {
        await assertCodeFree(trx, input.code, id);
        await assertCountry(trx, input.countryId);
        await assertVehicleRegion(trx, input.vehicleRegionId);
        const current = await repo.findById(trx, id);
        if (!current) throw new NotFoundError('nhà cung cấp', id);
        const administrativeAreaId = await resolveArea(
          trx,
          input.countryId,
          input.administrativeAreaId,
          current,
        );
        if (!(await repo.update(trx, id, { ...input, administrativeAreaId })))
          throw new NotFoundError('nhà cung cấp', id);
        return (await repo.findById(trx, id))!;
      }),

    /** Kiểm tra mã khi người dùng đang gõ (form NCC). */
    async codeAvailability(code: string, exceptId?: number) {
      return { available: !(await repo.findIdByCode(db, code, exceptId)) };
    },

    /** Ngừng dùng NCC: giá của NCC sẽ không còn trong kho giá (v_price_repository lọc status). */
    deactivate: (actorId: number, id: number) => setStatus(actorId, id, 'INACTIVE'),
    /**
     * Xoá NCC tạo nhầm / chưa dùng. Đã có hợp đồng, bảng giá hoặc quy tắc giá → 409 (gợi ý "Ngừng dùng"
     * để giữ lịch sử giá và báo giá cũ). Dịch vụ đã có giá / nằm trong tour → DB chặn → 409.
     */
    async remove(actorId: number, id: number) {
      const supplier = await requireSupplier(id);
      await assertScope(actorId, supplier.serviceCategory);
      await runInTx(actorId, async (trx) => {
        const usage = await repo.usage(trx, id);
        if (usage.contracts || usage.priceSheets || usage.pricingRules)
          throw new ConflictError(
            'Nhà cung cấp đã có hợp đồng, bảng giá hoặc quy tắc giá — không xoá được. Dùng "Ngừng dùng" để ẩn khỏi kho giá.',
            usage,
          );
        try {
          if (!(await repo.removeEmpty(trx, id))) throw new NotFoundError('nhà cung cấp', id);
        } catch (err) {
          if (isForeignKeyViolation(err))
            throw new ConflictError(
              'Dịch vụ của nhà cung cấp đã được dùng trong giá, tour hoặc báo giá — không xoá được. Dùng "Ngừng dùng".',
            );
          throw err;
        }
      });
    },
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

    /**
     * Ghi đè toàn bộ liên hệ (BE-SUP-11): có id = sửa, không id = thêm, id cũ vắng = xoá.
     * Thứ tự bỏ cờ chính → xoá → sửa → thêm để không vướng index 1 liên hệ chính.
     */
    async replaceContacts(actorId: number, supplierId: number, { contacts }: ReplaceContactsBody) {
      assertSinglePrimary(contacts);
      const ids = contacts.flatMap((c) => (c.id === undefined ? [] : [c.id]));
      if (new Set(ids).size !== ids.length) throw new BusinessRuleError('Một liên hệ xuất hiện 2 lần');

      return runInTx(actorId, async (trx) => {
        await requireSupplier(supplierId, trx);
        const existing = new Set((await repo.listContacts(trx, supplierId)).map((c) => c.id));
        const unknown = ids.find((id) => !existing.has(id));
        if (unknown !== undefined) throw new NotFoundError('liên hệ', unknown);

        await repo.clearPrimaryContact(trx, supplierId);
        await repo.deleteContactsExcept(trx, supplierId, ids);
        // PUT thay toàn bộ: trường không gửi được ghi null (không giữ giá trị cũ như PATCH).
        const full = ({ id: _id, ...c }: (typeof contacts)[number]) => ({
          name: c.name,
          position: c.position ?? null,
          phone: c.phone ?? null,
          email: c.email ?? null,
          zaloWechat: c.zaloWechat ?? null,
          isPrimary: c.isPrimary,
        });
        for (const c of contacts) {
          if (c.id !== undefined) await repo.updateContact(trx, supplierId, c.id, full(c));
        }
        await repo.insertContacts(
          trx,
          contacts.filter((c) => c.id === undefined).map((c) => ({ ...full(c), supplierId })),
        );
        const supplier = await requireSupplier(supplierId, trx);
        return { ...supplier, contacts: await repo.listContacts(trx, supplierId) };
      });
    },

    removeContact: (actorId: number, supplierId: number, contactId: number) =>
      runInTx(actorId, async (trx) => {
        if (!(await repo.deleteContact(trx, supplierId, contactId)))
          throw new NotFoundError('liên hệ', contactId);
      }),
  };
}

export type SuppliersService = ReturnType<typeof createSuppliersService>;
