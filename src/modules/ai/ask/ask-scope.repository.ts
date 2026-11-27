import { sql } from 'kysely';
import type { Executor } from '../../../db/database.js';

/** NCC sở hữu một giá — như prices.repository.listBySupplier. */
const OWNER = sql<number>`coalesce(h.supplier_id, vr.supplier_id, vs.supplier_id, r.supplier_id, a.supplier_id)`;

const priceOwners = (db: Executor) =>
  db
    .selectFrom('servicePrice as p')
    .leftJoin('roomType as rt', 'rt.id', 'p.roomTypeId')
    .leftJoin('hotel as h', 'h.id', 'rt.hotelId')
    .leftJoin('vehicleRoute as vr', 'vr.id', 'p.vehicleRouteId')
    .leftJoin('visaService as vs', 'vs.id', 'p.visaServiceId')
    .leftJoin('menuPackage as mp', 'mp.id', 'p.menuPackageId')
    .leftJoin('restaurant as r', 'r.id', 'mp.restaurantId')
    .leftJoin('ticketType as tt', 'tt.id', 'p.ticketTypeId')
    .leftJoin('attraction as a', 'a.id', 'tt.attractionId');

/** Dữ liệu xác định phạm vi câu hỏi (spec BE-AQA §5 bước 2) và các nguồn có cấu trúc (bước 4). */
export const askScopeRepository = {
  quotation: (db: Executor, id: number) =>
    db
      .selectFrom('quotation')
      .select(['id', 'quotationNumber', 'startDate', 'marketSegmentId'])
      .where('id', '=', id)
      .where('deletedAt', 'is', null)
      .executeTakeFirst(),

  /** NCC của các giá dùng trong báo giá. */
  quotationSupplierIds: async (db: Executor, quotationId: number) =>
    (
      await priceOwners(db)
        .innerJoin('quotationItem as qi', 'qi.servicePriceId', 'p.id')
        .select(OWNER.as('supplierId'))
        .distinct()
        .where('qi.quotationId', '=', quotationId)
        .execute()
    )
      .map((r) => Number(r.supplierId))
      .filter((n) => Number.isFinite(n) && n > 0),

  /** Dòng báo giá → NCC của giá + ngày đi, phân khúc của báo giá. */
  quotationItem: (db: Executor, id: number) =>
    priceOwners(db)
      .innerJoin('quotationItem as qi', 'qi.servicePriceId', 'p.id')
      .innerJoin('quotation as q', 'q.id', 'qi.quotationId')
      .select(['qi.id', 'qi.quotationId', 'q.startDate', 'q.marketSegmentId'])
      .select(OWNER.as('supplierId'))
      .where('qi.id', '=', id)
      .where('q.deletedAt', 'is', null)
      .executeTakeFirst(),

  suppliers: async (db: Executor, ids: number[]) =>
    ids.length
      ? db
          .selectFrom('supplier')
          .select(['id', 'name', 'serviceCategory'])
          .where('id', 'in', ids)
          .orderBy('id')
          .execute()
      : [],

  /** Tìm NCC theo tên model nhận ra trong câu hỏi (bỏ dấu, chứa chuỗi). Tối đa 5. */
  suppliersByName: async (db: Executor, names: string[]) => {
    const clean = [...new Set(names.map((n) => n.trim()).filter((n) => n.length >= 2))].slice(0, 5);
    if (!clean.length) return [];
    return db
      .selectFrom('supplier')
      .select(['id', 'name', 'serviceCategory'])
      .where((eb) =>
        eb.or(
          clean.map(
            (n) =>
              sql<boolean>`bbk_travel.unaccent_immutable(lower(name || ' ' || coalesce(name_en, '') || ' ' || coalesce(chinese_name, '')))
                LIKE '%' || bbk_travel.unaccent_immutable(lower(${n})) || '%'`,
          ),
        ),
      )
      .where('status', '!=', 'INACTIVE')
      .orderBy('id')
      .limit(5)
      .execute();
  },

  /** Quy tắc giá đang bật, còn hiệu lực ở ngày hỏi: riêng của các NCC + quy tắc chung của các loại dịch vụ. */
  rules: async (db: Executor, f: { supplierIds: number[]; categories: string[]; date: string }) => {
    if (!f.supplierIds.length && !f.categories.length) return [];
    return db
      .selectFrom('pricingRule as r')
      .leftJoin('supplier as s', 's.id', 'r.supplierId')
      .select([
        'r.id',
        'r.code',
        'r.name',
        'r.kind',
        'r.valueMode',
        'r.valueAmount',
        'r.currency',
        'r.focPaidQuantity',
        'r.focFreeQuantity',
        'r.minNights',
        'r.validFrom',
        'r.validTo',
        'r.note',
        'r.serviceCategories',
        's.name as supplierName',
      ])
      .where('r.status', '=', 'ACTIVE')
      .where('r.validFrom', '<=', f.date)
      .where('r.validTo', '>=', f.date)
      .where((eb) =>
        eb.or([
          ...(f.supplierIds.length ? [eb('r.supplierId', 'in', f.supplierIds)] : []),
          ...(f.categories.length
            ? [
                eb.and([
                  eb('r.supplierId', 'is', null),
                  sql<boolean>`r.service_categories && ${sql.val(f.categories)}::varchar[]`,
                ]),
              ]
            : []),
        ]),
      )
      .orderBy('r.code')
      .limit(15)
      .execute();
  },

  departmentByCode: (db: Executor, code: string) =>
    db.selectFrom('department').select(['code', 'name']).where('code', '=', code).executeTakeFirst(),
};

export type AskScopeRepository = typeof askScopeRepository;
