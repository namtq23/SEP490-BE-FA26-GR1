import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';

const fullName = (alias: string) =>
  sql<string>`concat_ws(' ', ${sql.ref(`${alias}.last_name`)}, ${sql.ref(`${alias}.middle_name`)}, ${sql.ref(`${alias}.first_name`)})`;

/** Báo giá còn làm tiếp được: sale mới được thêm làm người cùng sửa khi nhận mã khách. */
const OPEN_QUOTATION_STATUSES = ['DRAFT', 'READY', 'SENT'] as const;

/** Sale phụ trách mã khách (migration 0055, specs/truong-bp-sale). */
export const partnerOwnerRepository = {
  lockPartner: (db: Executor, id: number) =>
    db
      .selectFrom('partnerAgent')
      .select(['id', 'code', 'name', 'ownerUserId'])
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst(),

  ownerOf: (db: Executor, id: number) =>
    db.selectFrom('partnerAgent').select(['id', 'ownerUserId']).where('id', '=', id).executeTakeFirst(),

  exists: async (db: Executor, id: number) =>
    !!(await db.selectFrom('partnerAgent').select('id').where('id', '=', id).executeTakeFirst()),

  /** Khoá mọi mã khách một sale đang phụ trách (chuyển hàng loạt). */
  lockOwnedBy: (db: Executor, userId: number) =>
    db
      .selectFrom('partnerAgent')
      .select(['id', 'code', 'name', 'ownerUserId'])
      .where('ownerUserId', '=', userId)
      .orderBy('id')
      .forUpdate()
      .execute(),

  countOwnedBy: async (db: Executor, userId: number) => {
    const row = await db
      .selectFrom('partnerAgent')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .where('ownerUserId', '=', userId)
      .executeTakeFirstOrThrow();
    return Number(row.n);
  },

  /** Tài khoản + có vai trò SALE hay không (sale phụ trách phải là SALE đang hoạt động). */
  findUser: (db: Executor, userId: number) =>
    db
      .selectFrom('appUser as u')
      .select((eb) => [
        'u.id',
        'u.status',
        fullName('u').as('fullName'),
        eb
          .exists(
            eb
              .selectFrom('userRole as ur')
              .innerJoin('role as r', 'r.id', 'ur.roleId')
              .select(sql.lit(1).as('one'))
              .whereRef('ur.userId', '=', 'u.id')
              .where('r.code', '=', 'SALE'),
          )
          .as('isSale'),
      ])
      .where('u.id', '=', userId)
      .executeTakeFirst(),

  async setOwner(db: Executor, partnerIds: number[], userId: number) {
    if (!partnerIds.length) return;
    await db.updateTable('partnerAgent').set({ ownerUserId: userId }).where('id', 'in', partnerIds).execute();
  },

  async logHistory(
    db: Executor,
    rows: {
      partnerAgentId: number;
      fromUserId: number | null;
      toUserId: number;
      reason: string | null;
      actorId: number;
    }[],
  ) {
    if (!rows.length) return [];
    const ids = await db.insertInto('partnerAgentOwnerHistory').values(rows).returning('id').execute();
    return ids.map((r) => r.id);
  },

  /** Mã báo giá (mọi phiên bản dùng chung) còn mở của các mã khách, không tính bản do chính `userId` tạo. */
  openQuotationNumbers: async (db: Executor, partnerIds: number[], userId: number) => {
    if (!partnerIds.length) return [];
    const rows = await db
      .selectFrom('quotation')
      .select('quotationNumber')
      .distinct()
      .where('partnerAgentId', 'in', partnerIds)
      .where('status', 'in', OPEN_QUOTATION_STATUSES)
      .where('deletedAt', 'is', null)
      .where('createdBy', '<>', userId)
      .execute();
    return rows.map((r) => r.quotationNumber);
  },

  async shareQuotations(db: Executor, quotationNumbers: string[], userId: number, grantedBy: number) {
    if (!quotationNumbers.length) return;
    await db
      .insertInto('quotationCollaborator')
      .values(quotationNumbers.map((quotationNumber) => ({ quotationNumber, userId, grantedBy })))
      .onConflict((oc) => oc.columns(['quotationNumber', 'userId']).doNothing())
      .execute();
  },

  /** Sale đang hoạt động (vai trò SALE) để chọn làm người phụ trách, kèm số mã khách đang giữ. */
  candidates: (db: Executor) =>
    db
      .selectFrom('appUser as u')
      .innerJoin('userRole as ur', 'ur.userId', 'u.id')
      .innerJoin('role as r', 'r.id', 'ur.roleId')
      .select((eb) => [
        'u.id',
        'u.employeeCode',
        fullName('u').as('fullName'),
        eb
          .selectFrom('partnerAgent as p')
          .select((sub) => sub.fn.countAll<number>().as('n'))
          .whereRef('p.ownerUserId', '=', 'u.id')
          .as('partnerCount'),
      ])
      .where('r.code', '=', 'SALE')
      .where('u.status', '=', 'ACTIVE')
      .orderBy('u.lastName')
      .orderBy('u.firstName')
      .execute(),

  history: (db: Executor, partnerId: number) =>
    db
      .selectFrom('partnerAgentOwnerHistory as h')
      .leftJoin('appUser as f', 'f.id', 'h.fromUserId')
      .leftJoin('appUser as t', 't.id', 'h.toUserId')
      .leftJoin('appUser as a', 'a.id', 'h.actorId')
      .select([
        'h.id',
        'h.fromUserId',
        'h.toUserId',
        'h.actorId',
        'h.reason',
        'h.createdAt',
        fullName('f').as('fromName'),
        fullName('t').as('toName'),
        fullName('a').as('actorName'),
      ])
      .where('h.partnerAgentId', '=', partnerId)
      .orderBy('h.createdAt', 'desc')
      .orderBy('h.id', 'desc')
      .execute(),
};

export type PartnerOwnerRepository = typeof partnerOwnerRepository;
