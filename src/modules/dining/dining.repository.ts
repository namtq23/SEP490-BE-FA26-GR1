import { sql, type ExpressionBuilder, type Insertable, type Updateable } from 'kysely';
import type { DB, Executor } from '../../db/database.js';
import { offsetOf } from '../../shared/http/pagination.js';
import { compact, hasKeys } from '../../shared/object.js';
import { parseMenuItems } from './menu-items.js';
import type { RestaurantListQuery } from './dining.schemas.js';

const n = (v: unknown) => Number(v ?? 0);
const today = sql<string>`CURRENT_DATE`;

/** Số gói menu + số giá đang dùng hôm nay của nhà hàng `r` (subquery, không N+1). */
const restaurantCounts = (eb: ExpressionBuilder<DB & { r: DB['restaurant'] }, 'r'>) => [
  eb
    .selectFrom('menuPackage as m')
    .whereRef('m.restaurantId', '=', 'r.id')
    .select(eb.fn.countAll<number>().as('n'))
    .as('menuPackageCount'),
  eb
    .selectFrom('servicePrice as p')
    .innerJoin('menuPackage as m', 'm.id', 'p.menuPackageId')
    .whereRef('m.restaurantId', '=', 'r.id')
    .where('p.isActive', '=', true)
    .where('p.validFrom', '<=', today)
    .where('p.validTo', '>=', today)
    .select(eb.fn.countAll<number>().as('n'))
    .as('activePriceCount'),
];

/** Số giá đang dùng hôm nay của gói menu `m`. */
const menuPriceCount = (eb: ExpressionBuilder<DB & { m: DB['menuPackage'] }, 'm'>) =>
  eb
    .selectFrom('servicePrice as p')
    .whereRef('p.menuPackageId', '=', 'm.id')
    .where('p.isActive', '=', true)
    .where('p.validFrom', '<=', today)
    .where('p.validTo', '>=', today)
    .select(eb.fn.countAll<number>().as('n'))
    .as('activePriceCount');

const RESTAURANT_COLUMNS = [
  'r.id',
  'r.supplierId',
  'r.name',
  'r.address',
  'r.cuisineType',
  'r.status',
] as const;
const MENU_COLUMNS = [
  'm.id',
  'm.restaurantId',
  'm.name',
  'm.mealType',
  'm.menuContent',
  'm.menuItems',
  'm.minimumGuests',
  'm.isActive',
] as const;

const withCounts = <T extends { menuPackageCount?: unknown; activePriceCount?: unknown }>(r: T) => ({
  ...r,
  menuPackageCount: n(r.menuPackageCount),
  activePriceCount: n(r.activePriceCount),
});
const withRef = <T extends { id: number; activePriceCount?: unknown; menuItems?: unknown }>(m: T) => ({
  ...m,
  serviceRef: `MENU:${m.id}`,
  activePriceCount: n(m.activePriceCount),
  // Cột jsonb nên type chỉ là Json: validate lại, dòng sai hình trả null (xem menu-items.ts).
  menuItems: parseMenuItems(m.menuItems),
});

export const diningRepository = {
  async listBySupplier(db: Executor, supplierId: number) {
    const rows = await db
      .selectFrom('restaurant as r')
      .select(RESTAURANT_COLUMNS)
      .select(restaurantCounts)
      .where('r.supplierId', '=', supplierId)
      .orderBy('r.name')
      .orderBy('r.id')
      .execute();
    return rows.map(withCounts);
  },

  /** BE-DIN-06: mặc định chỉ ACTIVE; search khớp tên nhà hàng hoặc tên NCC. */
  async search(db: Executor, q: RestaurantListQuery) {
    let base = db.selectFrom('restaurant as r').innerJoin('supplier as s', 's.id', 'r.supplierId');
    if (q.supplierId) base = base.where('r.supplierId', '=', q.supplierId);
    if (q.status !== 'ALL') base = base.where('r.status', '=', q.status);
    if (q.cuisineType) base = base.where('r.cuisineType', 'ilike', `%${q.cuisineType}%`);
    if (q.search) {
      const term = `%${q.search}%`;
      base = base.where((eb) => eb.or([eb('r.name', 'ilike', term), eb('s.name', 'ilike', term)]));
    }
    const [rows, count] = await Promise.all([
      base
        .select(RESTAURANT_COLUMNS)
        .select(['s.code as supplierCode', 's.name as supplierName'])
        .select(restaurantCounts)
        .orderBy('s.name')
        .orderBy('r.name')
        .orderBy('r.id')
        .limit(q.pageSize)
        .offset(offsetOf(q))
        .execute(),
      base.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
    ]);
    return { rows: rows.map(withCounts), total: n(count.total) };
  },

  async findRestaurant(db: Executor, id: number) {
    const row = await db
      .selectFrom('restaurant as r')
      .select(RESTAURANT_COLUMNS)
      .select(restaurantCounts)
      .where('r.id', '=', id)
      .executeTakeFirst();
    return row && withCounts(row);
  },

  findSupplier: (db: Executor, id: number) =>
    db
      .selectFrom('supplier')
      .select(['id', 'code', 'name', 'status'])
      .where('id', '=', id)
      .executeTakeFirstOrThrow(),

  insertRestaurant: (db: Executor, v: Omit<Insertable<DB['restaurant']>, 'supplierCategory'>) =>
    db.insertInto('restaurant').values(v).returning('id').executeTakeFirstOrThrow(),

  async updateRestaurant(db: Executor, id: number, v: Updateable<DB['restaurant']>) {
    const values = compact(v);
    if (hasKeys(values)) await db.updateTable('restaurant').set(values).where('id', '=', id).execute();
  },

  async restaurantUsage(db: Executor, id: number) {
    const count = (table: 'menuPackage' | 'partnerServiceRestriction') =>
      db
        .selectFrom(table)
        .select((eb) => eb.fn.countAll<number>().as('n'))
        .where('restaurantId', '=', id)
        .executeTakeFirstOrThrow();
    const [menus, restrictions] = await Promise.all([
      count('menuPackage'),
      count('partnerServiceRestriction'),
    ]);
    return { menuPackages: n(menus.n), restrictions: n(restrictions.n) };
  },

  async deleteRestaurant(db: Executor, id: number) {
    await db.deleteFrom('restaurant').where('id', '=', id).execute();
  },

  // ---------------- Gói menu ----------------
  async listMenus(db: Executor, restaurantId: number) {
    const rows = await db
      .selectFrom('menuPackage as m')
      .select(MENU_COLUMNS)
      .select(menuPriceCount)
      .where('m.restaurantId', '=', restaurantId)
      .orderBy('m.name')
      .orderBy('m.id')
      .execute();
    return rows.map(withRef);
  },

  async findMenu(db: Executor, id: number) {
    const row = await db
      .selectFrom('menuPackage as m')
      .innerJoin('restaurant as r', 'r.id', 'm.restaurantId')
      .innerJoin('supplier as s', 's.id', 'r.supplierId')
      .select(MENU_COLUMNS)
      .select(menuPriceCount)
      .select(['r.name as restaurantName', 'r.status as restaurantStatus', 's.id as supplierId'])
      .select(['s.code as supplierCode', 's.name as supplierName'])
      .where('m.id', '=', id)
      .executeTakeFirst();
    return row && withRef(row);
  },

  insertMenu: (db: Executor, v: Insertable<DB['menuPackage']>) =>
    db.insertInto('menuPackage').values(v).returning('id').executeTakeFirstOrThrow(),

  async updateMenu(db: Executor, id: number, v: Omit<Updateable<DB['menuPackage']>, 'restaurantId'>) {
    const values = compact(v);
    if (hasKeys(values)) await db.updateTable('menuPackage').set(values).where('id', '=', id).execute();
  },

  async menuUsage(db: Executor, id: number) {
    const count = (table: 'servicePrice' | 'tourItem') =>
      db
        .selectFrom(table)
        .select((eb) => eb.fn.countAll<number>().as('n'))
        .where('menuPackageId', '=', id)
        .executeTakeFirstOrThrow();
    const [prices, items] = await Promise.all([count('servicePrice'), count('tourItem')]);
    return { servicePrices: n(prices.n), tourItems: n(items.n) };
  },

  async deleteMenu(db: Executor, id: number) {
    await db.deleteFrom('menuPackage').where('id', '=', id).execute();
  },
};

export type DiningRepository = typeof diningRepository;
