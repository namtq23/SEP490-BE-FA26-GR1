import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';
import { Permission } from '../../shared/permissions.js';

const fullName = sql<string>`concat_ws(' ', u.last_name, u.middle_name, u.first_name)`;

/** Người cùng sửa báo giá: cấp theo MÃ báo giá (mọi phiên bản), không gồm đoàn. */
export const quotationCollaboratorsRepository = {
  async isCollaborator(db: Executor, quotationNumber: string, userId: number) {
    const row = await db
      .selectFrom('quotationCollaborator')
      .select('userId')
      .where('quotationNumber', '=', quotationNumber)
      .where('userId', '=', userId)
      .executeTakeFirst();
    return !!row;
  },

  list: (db: Executor, quotationNumber: string) =>
    db
      .selectFrom('quotationCollaborator as c')
      .innerJoin('appUser as u', 'u.id', 'c.userId')
      .select(['c.userId', 'u.employeeCode', fullName.as('fullName'), 'c.grantedAt'])
      .where('c.quotationNumber', '=', quotationNumber)
      .orderBy('c.grantedAt')
      .execute(),

  /** Thay toàn bộ danh sách: bỏ người không còn trong userIds, thêm người mới (giữ granted_at người cũ). */
  async replace(trx: Executor, quotationNumber: string, userIds: number[], grantedBy: number) {
    let del = trx.deleteFrom('quotationCollaborator').where('quotationNumber', '=', quotationNumber);
    if (userIds.length) del = del.where('userId', 'not in', userIds);
    await del.execute();
    if (!userIds.length) return;
    await trx
      .insertInto('quotationCollaborator')
      .values(userIds.map((userId) => ({ quotationNumber, userId, grantedBy })))
      .onConflict((oc) => oc.columns(['quotationNumber', 'userId']).doNothing())
      .execute();
  },

  /**
   * Người có thể được cấp: tài khoản ACTIVE có quyền hiệu lực quotation.manage
   * (vai trò ∪ GRANT riêng − REVOKE riêng, như auth.listPermissionCodes).
   */
  candidates: (db: Executor) =>
    db
      .selectFrom('appUser as u')
      .select(['u.id as userId', 'u.employeeCode', fullName.as('fullName')])
      .where('u.status', '=', 'ACTIVE')
      .where((eb) => {
        const perm = eb
          .selectFrom('permission as p')
          .select('p.id')
          .where('p.code', '=', Permission.QuotationManage);
        const override = (effect: 'GRANT' | 'REVOKE') =>
          eb.exists(
            eb
              .selectFrom('userPermission as up')
              .select(sql.lit(1).as('one'))
              .whereRef('up.userId', '=', 'u.id')
              .where('up.effect', '=', effect)
              .where('up.permissionId', 'in', perm),
          );
        return eb.and([
          eb.or([
            eb.exists(
              eb
                .selectFrom('userRole as ur')
                .innerJoin('rolePermission as rp', 'rp.roleId', 'ur.roleId')
                .select(sql.lit(1).as('one'))
                .whereRef('ur.userId', '=', 'u.id')
                .where('rp.permissionId', 'in', perm),
            ),
            override('GRANT'),
          ]),
          eb.not(override('REVOKE')),
        ]);
      })
      .orderBy('u.lastName')
      .orderBy('u.firstName')
      .execute(),
};

export type QuotationCollaboratorsRepository = typeof quotationCollaboratorsRepository;
