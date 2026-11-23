import type { Insertable, Updateable } from 'kysely';
import type { DB, Executor } from '../../db/database.js';
import { offsetOf } from '../../shared/http/pagination.js';
import { compact, hasKeys } from '../../shared/object.js';
import type { SupplierListQuery } from './suppliers.schemas.js';

export const suppliersRepository = {
  async list(db: Executor, q: SupplierListQuery) {
    let base = db
      .selectFrom('supplier')
      .leftJoin('country', 'country.id', 'supplier.countryId')
      .leftJoin('vehicleRegion', 'vehicleRegion.id', 'supplier.vehicleRegionId')
      .leftJoin('administrativeArea as area', 'area.id', 'supplier.administrativeAreaId');
    if (q.serviceCategory) base = base.where('supplier.serviceCategory', '=', q.serviceCategory);
    if (q.status) base = base.where('supplier.status', '=', q.status);
    if (q.countryId) base = base.where('supplier.countryId', '=', q.countryId);
    if (q.areaId) base = base.where('supplier.administrativeAreaId', '=', q.areaId);
    if (q.search) {
      const term = `%${q.search}%`;
      base = base.where((eb) =>
        eb.or([
          eb('supplier.code', 'ilike', term),
          eb('supplier.name', 'ilike', term),
          eb('supplier.chineseName', 'ilike', term),
        ]),
      );
    }
    const [rows, count] = await Promise.all([
      base
        .selectAll('supplier')
        .select([
          'country.code as countryCode',
          'country.name as countryName',
          'vehicleRegion.name as vehicleRegionName',
          'area.name as administrativeAreaName',
        ])
        .orderBy('supplier.name')
        .orderBy('supplier.id')
        .limit(q.pageSize)
        .offset(offsetOf(q))
        .execute(),
      base.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
    ]);
    return { rows, total: count.total };
  },

  /** NCC kèm mã/tên khu vực (quốc gia) và vùng miền (nếu có). */
  findById: (db: Executor, id: number) =>
    db
      .selectFrom('supplier')
      .leftJoin('country', 'country.id', 'supplier.countryId')
      .leftJoin('vehicleRegion', 'vehicleRegion.id', 'supplier.vehicleRegionId')
      .leftJoin('administrativeArea as area', 'area.id', 'supplier.administrativeAreaId')
      .selectAll('supplier')
      .select([
        'country.code as countryCode',
        'country.name as countryName',
        'vehicleRegion.name as vehicleRegionName',
        'area.name as administrativeAreaName',
      ])
      .where('supplier.id', '=', id)
      .executeTakeFirst(),

  countryExists: async (db: Executor, id: number) =>
    !!(await db.selectFrom('country').select('id').where('id', '=', id).executeTakeFirst()),

  /** Tỉnh/thành có tồn tại và thuộc đúng quốc gia của NCC (khớp khoá ngoại phức hợp 0018). */
  areaInCountry: async (db: Executor, areaId: number, countryId: number) =>
    !!(await db
      .selectFrom('administrativeArea')
      .select('id')
      .where('id', '=', areaId)
      .where('countryId', '=', countryId)
      .executeTakeFirst()),

  vehicleRegionExists: async (db: Executor, id: number) =>
    !!(await db.selectFrom('vehicleRegion').select('id').where('id', '=', id).executeTakeFirst()),

  /** NCC khác đang dùng mã này (bỏ qua `exceptId` khi sửa). */
  findIdByCode(db: Executor, code: string, exceptId?: number) {
    let q = db.selectFrom('supplier').select('id').where('code', '=', code);
    if (exceptId !== undefined) q = q.where('id', '<>', exceptId);
    return q.executeTakeFirst();
  },

  insert: (db: Executor, v: Insertable<DB['supplier']>) =>
    db.insertInto('supplier').values(v).returningAll().executeTakeFirstOrThrow(),

  update(db: Executor, id: number, v: Updateable<DB['supplier']>) {
    const values = compact(v);
    if (!hasKeys(values)) return suppliersRepository.findById(db, id);
    return db.updateTable('supplier').set(values).where('id', '=', id).returningAll().executeTakeFirst();
  },

  // ---- Liên hệ ----
  listContacts: (db: Executor, supplierId: number) =>
    db
      .selectFrom('supplierContact')
      .selectAll()
      .where('supplierId', '=', supplierId)
      .orderBy('isPrimary', 'desc')
      .orderBy('id')
      .execute(),

  insertContact: (db: Executor, v: Insertable<DB['supplierContact']>) =>
    db.insertInto('supplierContact').values(v).returningAll().executeTakeFirstOrThrow(),

  /** Thêm nhiều liên hệ một lần (mảng rỗng → không gọi DB). */
  async insertContacts(db: Executor, values: Insertable<DB['supplierContact']>[]) {
    if (values.length === 0) return [];
    return db.insertInto('supplierContact').values(values).returningAll().execute();
  },

  updateContact(db: Executor, supplierId: number, id: number, v: Updateable<DB['supplierContact']>) {
    const values = compact(v);
    if (!hasKeys(values))
      return db
        .selectFrom('supplierContact')
        .selectAll()
        .where('id', '=', id)
        .where('supplierId', '=', supplierId)
        .executeTakeFirst();
    return db
      .updateTable('supplierContact')
      .set(values)
      .where('id', '=', id)
      .where('supplierId', '=', supplierId)
      .returningAll()
      .executeTakeFirst();
  },

  /** Bỏ cờ liên hệ chính hiện tại (index duy nhất: mỗi NCC tối đa 1 liên hệ chính). */
  async clearPrimaryContact(db: Executor, supplierId: number, exceptId?: number) {
    let q = db
      .updateTable('supplierContact')
      .set({ isPrimary: false })
      .where('supplierId', '=', supplierId)
      .where('isPrimary', '=', true);
    if (exceptId !== undefined) q = q.where('id', '<>', exceptId);
    await q.execute();
  },

  /** Xoá mọi liên hệ của NCC trừ các id giữ lại (mảng rỗng = xoá hết). */
  async deleteContactsExcept(db: Executor, supplierId: number, keepIds: number[]) {
    let q = db.deleteFrom('supplierContact').where('supplierId', '=', supplierId);
    if (keepIds.length > 0) q = q.where('id', 'not in', keepIds);
    await q.execute();
  },

  async deleteContact(db: Executor, supplierId: number, id: number): Promise<boolean> {
    const res = await db
      .deleteFrom('supplierContact')
      .where('id', '=', id)
      .where('supplierId', '=', supplierId)
      .executeTakeFirst();
    return res.numDeletedRows > 0n;
  },

  /** Dữ liệu giá đang gắn với NCC — còn thì không cho xoá (dùng "Ngừng dùng" để giữ lịch sử). */
  async usage(db: Executor, supplierId: number) {
    const count = (table: 'priceContract' | 'priceSheet' | 'pricingRule') =>
      db
        .selectFrom(table)
        .where('supplierId', '=', supplierId)
        .select((eb) => eb.fn.countAll<string>().as('n'))
        .executeTakeFirstOrThrow()
        .then((r) => Number(r.n));
    const [contracts, priceSheets, pricingRules] = await Promise.all([
      count('priceContract'),
      count('priceSheet'),
      count('pricingRule'),
    ]);
    return { contracts, priceSheets, pricingRules };
  },

  /**
   * Xoá NCC cùng danh mục dịch vụ chưa dùng (hạng phòng, loại vé, suất ăn, tuyến xe, dịch vụ visa).
   * Liên hệ xoá theo ON DELETE CASCADE. Dịch vụ đã có giá / nằm trong tour → DB ném 23503 (service bắt).
   */
  async removeEmpty(db: Executor, supplierId: number): Promise<boolean> {
    const hotels = db.selectFrom('hotel').where('supplierId', '=', supplierId).select('id');
    const attractions = db.selectFrom('attraction').where('supplierId', '=', supplierId).select('id');
    const restaurants = db.selectFrom('restaurant').where('supplierId', '=', supplierId).select('id');
    await db.deleteFrom('roomType').where('hotelId', 'in', hotels).execute();
    await db.deleteFrom('hotel').where('supplierId', '=', supplierId).execute();
    await db.deleteFrom('ticketType').where('attractionId', 'in', attractions).execute();
    await db.deleteFrom('attraction').where('supplierId', '=', supplierId).execute();
    await db.deleteFrom('menuPackage').where('restaurantId', 'in', restaurants).execute();
    await db.deleteFrom('partnerServiceRestriction').where('restaurantId', 'in', restaurants).execute();
    await db.deleteFrom('restaurant').where('supplierId', '=', supplierId).execute();
    await db.deleteFrom('vehicleRoute').where('supplierId', '=', supplierId).execute();
    await db.deleteFrom('visaService').where('supplierId', '=', supplierId).execute();
    const res = await db.deleteFrom('supplier').where('id', '=', supplierId).executeTakeFirst();
    return Number(res.numDeletedRows) > 0;
  },
};

export type SuppliersRepository = typeof suppliersRepository;
