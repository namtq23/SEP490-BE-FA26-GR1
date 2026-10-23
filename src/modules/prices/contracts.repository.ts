import { sql, type Insertable, type Updateable } from 'kysely';
import type { DB, Executor } from '../../db/database.js';
import { offsetOf } from '../../shared/http/pagination.js';
import { compact, hasKeys } from '../../shared/object.js';
import type { ContractListQuery } from './contracts.schemas.js';

/** Ngày tính trạng thái: tham số hoặc hôm nay theo giờ DB. */
const asOfDate = (asOf?: string) => (asOf ? sql<string>`${asOf}::date` : sql<string>`CURRENT_DATE`);

/** UPCOMING / EXPIRED / EXPIRING (≤ n ngày) / ACTIVE — dùng chung cho HĐ và phụ lục. */
const statusOf = (alias: string, asOf: ReturnType<typeof asOfDate>, expiringWithinDays: number) =>
  sql<'UPCOMING' | 'ACTIVE' | 'EXPIRING' | 'EXPIRED'>`CASE
    WHEN ${sql.ref(`${alias}.valid_from`)} > ${asOf} THEN 'UPCOMING'
    WHEN ${sql.ref(`${alias}.valid_to`)} < ${asOf} THEN 'EXPIRED'
    WHEN ${sql.ref(`${alias}.valid_to`)} - ${asOf} <= ${expiringWithinDays} THEN 'EXPIRING'
    ELSE 'ACTIVE' END`;

const n = (v: unknown) => Number(v ?? 0);

export const contractsRepository = {
  /** BE-PRC-01: danh sách kèm NCC, trạng thái, đếm phụ lục và giá đang dùng (subquery, không N+1). */
  async listContracts(db: Executor, q: ContractListQuery) {
    const asOf = asOfDate(q.asOf);
    const status = statusOf('c', asOf, q.expiringWithinDays);
    let base = db.selectFrom('priceContract as c').innerJoin('supplier as s', 's.id', 'c.supplierId');
    if (q.supplierId) base = base.where('c.supplierId', '=', q.supplierId);
    if (q.activeOn) base = base.where('c.validFrom', '<=', q.activeOn).where('c.validTo', '>=', q.activeOn);
    if (q.search) base = base.where('c.contractNumber', 'ilike', `%${q.search}%`);
    if (q.status) base = base.where(status, '=', q.status);

    let rowsQuery = base
      .selectAll('c')
      .select([
        's.code as supplierCode',
        's.name as supplierName',
        status.as('status'),
        sql<number>`c.valid_to - ${asOf}`.as('daysToExpiry'),
      ])
      .select((eb) => [
        eb
          .selectFrom('contractAddendum as a')
          .whereRef('a.priceContractId', '=', 'c.id')
          .select(eb.fn.countAll<number>().as('n'))
          .as('addendumCount'),
        eb
          .selectFrom('servicePrice as p')
          .whereRef('p.priceContractId', '=', 'c.id')
          .where('p.isActive', '=', true)
          .select(eb.fn.countAll<number>().as('n'))
          .as('priceCount'),
      ]);
    // Lọc sắp hết hạn: HĐ hết hạn sớm nhất lên đầu.
    rowsQuery =
      q.status === 'EXPIRING'
        ? rowsQuery.orderBy('c.validTo').orderBy('c.id')
        : rowsQuery.orderBy('c.validFrom', 'desc').orderBy('c.id');

    const [rows, count] = await Promise.all([
      rowsQuery.limit(q.pageSize).offset(offsetOf(q)).execute(),
      base.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
    ]);
    return {
      rows: rows.map((r) => ({
        ...r,
        daysToExpiry: n(r.daysToExpiry),
        addendumCount: n(r.addendumCount),
        priceCount: n(r.priceCount),
      })),
      total: n(count.total),
    };
  },

  findContract: (db: Executor, id: number) =>
    db.selectFrom('priceContract').selectAll().where('id', '=', id).executeTakeFirst(),

  /** Trạng thái + NCC cho chi tiết HĐ (BE-PRC-02). */
  findContractDetail: (db: Executor, id: number) =>
    db
      .selectFrom('priceContract as c')
      .innerJoin('supplier as s', 's.id', 'c.supplierId')
      .selectAll('c')
      .select([
        's.code as supplierCode',
        's.name as supplierName',
        statusOf('c', asOfDate(), 30).as('status'),
        sql<number>`c.valid_to - CURRENT_DATE`.as('daysToExpiry'),
      ])
      .where('c.id', '=', id)
      .executeTakeFirst(),

  async countContractPrices(db: Executor, contractId: number) {
    const row = await db
      .selectFrom('servicePrice')
      .select((eb) => [
        eb.fn.countAll<number>().filterWhere('isActive', '=', true).as('active'),
        eb.fn.countAll<number>().filterWhere('isActive', '=', false).as('inactive'),
      ])
      .where('priceContractId', '=', contractId)
      .executeTakeFirstOrThrow();
    return { active: n(row.active), inactive: n(row.inactive) };
  },

  findSupplierCode: (db: Executor, supplierId: number) =>
    db.selectFrom('supplier').select('code').where('id', '=', supplierId).executeTakeFirst(),

  /** Số HĐ đã dùng của 1 NCC có tiền tố `<mã NCC>-<năm>-` — dùng để sinh số kế tiếp. */
  async contractNumbersWithPrefix(db: Executor, supplierId: number, prefix: string) {
    const rows = await db
      .selectFrom('priceContract')
      .select('contractNumber')
      .where('supplierId', '=', supplierId)
      .where('contractNumber', 'like', `${prefix}%`)
      .execute();
    return rows.map((r) => r.contractNumber);
  },

  findIdByContractNumber(db: Executor, supplierId: number, contractNumber: string, exceptId?: number) {
    let q = db
      .selectFrom('priceContract')
      .select('id')
      .where('supplierId', '=', supplierId)
      .where('contractNumber', '=', contractNumber);
    if (exceptId !== undefined) q = q.where('id', '<>', exceptId);
    return q.executeTakeFirst();
  },

  insertContract: (db: Executor, v: Insertable<DB['priceContract']>) =>
    db.insertInto('priceContract').values(v).returningAll().executeTakeFirstOrThrow(),

  updateContract(db: Executor, id: number, v: Updateable<DB['priceContract']>) {
    const values = compact(v);
    if (!hasKeys(values)) return contractsRepository.findContract(db, id);
    return db.updateTable('priceContract').set(values).where('id', '=', id).returningAll().executeTakeFirst();
  },

  async deleteContract(db: Executor, id: number) {
    await db.deleteFrom('priceContract').where('id', '=', id).execute();
  },

  // ---------------- Phụ lục ----------------
  /** BE-PRC-06: phụ lục của HĐ kèm trạng thái và số giá gắn phụ lục (kể cả đã ẩn). */
  async listAddenda(db: Executor, contractId: number) {
    const rows = await db
      .selectFrom('contractAddendum as a')
      .selectAll('a')
      .select(statusOf('a', asOfDate(), 30).as('status'))
      .select((eb) =>
        eb
          .selectFrom('servicePrice as p')
          .whereRef('p.contractAddendumId', '=', 'a.id')
          .select(eb.fn.countAll<number>().as('n'))
          .as('priceCount'),
      )
      .where('a.priceContractId', '=', contractId)
      .orderBy('a.validFrom')
      .orderBy('a.id')
      .execute();
    return rows.map((r) => ({ ...r, priceCount: n(r.priceCount) }));
  },

  findAddendum: (db: Executor, id: number) =>
    db.selectFrom('contractAddendum').selectAll().where('id', '=', id).executeTakeFirst(),

  /** Phụ lục nằm ngoài khoảng [from, to] — chặn thu hẹp HĐ (DB không kiểm phần này). */
  addendaOutside: (db: Executor, contractId: number, from: string, to: string) =>
    db
      .selectFrom('contractAddendum')
      .select(['addendumNumber', 'validFrom', 'validTo'])
      .where('priceContractId', '=', contractId)
      .where((eb) => eb.or([eb('validFrom', '<', from), eb('validTo', '>', to)]))
      .execute(),

  /** Loại HĐ/phụ lục trong danh mục (Cấu hình › Loại hợp đồng) — service kiểm mã trước khi ghi. */
  findContractKind: (db: Executor, code: string) =>
    db
      .selectFrom('contractKind')
      .select(['code', 'name', 'isAddendum', 'disabled'])
      .where('code', '=', code)
      .executeTakeFirst(),

  /** Version lớn nhất của cùng (HĐ, loại phụ lục) — phụ lục mới lấy max+1. */
  async maxAddendumVersion(db: Executor, contractId: number, kind: string) {
    const row = await db
      .selectFrom('contractAddendum')
      .select((eb) => eb.fn.max('version').as('maxVersion'))
      .where('priceContractId', '=', contractId)
      .where('kind', '=', kind)
      .executeTakeFirst();
    return Number(row?.maxVersion ?? 0);
  },

  /** Phụ lục cùng (HĐ, loại) chưa bị thay thế — version mới sẽ supersede các bản này. */
  latestAddendum: (db: Executor, contractId: number, kind: string) =>
    db
      .selectFrom('contractAddendum')
      .select(['id', 'version'])
      .where('priceContractId', '=', contractId)
      .where('kind', '=', kind)
      .where('supersededBy', 'is', null)
      .orderBy('version', 'desc')
      .executeTakeFirst(),

  insertAddendum: (db: Executor, v: Insertable<DB['contractAddendum']>) =>
    db.insertInto('contractAddendum').values(v).returningAll().executeTakeFirstOrThrow(),

  updateAddendum(db: Executor, id: number, v: Updateable<DB['contractAddendum']>) {
    const values = compact(v);
    if (!hasKeys(values)) return contractsRepository.findAddendum(db, id);
    return db
      .updateTable('contractAddendum')
      .set(values)
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirst();
  },

  async countAddendumPrices(db: Executor, addendumId: number) {
    const row = await db
      .selectFrom('servicePrice')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .where('contractAddendumId', '=', addendumId)
      .executeTakeFirstOrThrow();
    return n(row.n);
  },

  async deleteAddendum(db: Executor, id: number) {
    await db.deleteFrom('contractAddendum').where('id', '=', id).execute();
  },
};

export type ContractsRepository = typeof contractsRepository;
