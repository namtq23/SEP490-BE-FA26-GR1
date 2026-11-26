import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';
import { Permission } from '../../shared/permissions.js';

export type ApprovalAction = 'SUBMIT' | 'WITHDRAW' | 'APPROVE' | 'REJECT' | 'RESET';
export type ApprovalStatus = 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';

/** Duyệt báo giá trước khi gửi (migration 0048). */
export const quotationApprovalRepository = {
  /** Khoá dòng báo giá để hai thao tác duyệt không chạy chồng nhau. */
  lock: (db: Executor, quotationId: number) =>
    db
      .selectFrom('quotation')
      .select(['id', 'approvalStatus', 'createdBy', 'sentAt', 'status', 'quotationNumber', 'versionNumber'])
      .where('id', '=', quotationId)
      .where('deletedAt', 'is', null)
      .forUpdate()
      .executeTakeFirst(),

  async setStatus(db: Executor, quotationId: number, status: ApprovalStatus) {
    await db.updateTable('quotation').set({ approvalStatus: status }).where('id', '=', quotationId).execute();
  },

  async log(
    db: Executor,
    quotationId: number,
    action: ApprovalAction,
    actorId: number,
    comment?: string | null,
  ) {
    const row = await db
      .insertInto('quotationApproval')
      .values({ quotationId, action, actorId, comment: comment?.trim() || null })
      .returning('id')
      .executeTakeFirstOrThrow();
    return row.id;
  },

  list: (db: Executor, quotationId: number) =>
    db
      .selectFrom('quotationApproval as a')
      .leftJoin('appUser as u', 'u.id', 'a.actorId')
      .select([
        'a.id',
        'a.action',
        'a.comment',
        'a.actorId',
        'u.lastName',
        'u.middleName',
        'u.firstName',
        'a.createdAt',
      ])
      .where('a.quotationId', '=', quotationId)
      .orderBy('a.createdAt', 'desc')
      .orderBy('a.id', 'desc')
      .execute(),

  /** Người dùng đang hoạt động có quyền hiệu lực `quotation.approve` (vai trò ∪ GRANT − REVOKE). */
  async listApproverIds(db: Executor): Promise<number[]> {
    const { rows } = await sql<{ id: number }>`
      select u.id from bbk_travel.app_user u
      cross join (select id from bbk_travel.permission where code = ${Permission.QuotationApprove}) p
      where u.status = 'ACTIVE'
        and (exists (select 1 from bbk_travel.user_role ur
                     join bbk_travel.role_permission rp on rp.role_id = ur.role_id
                     where ur.user_id = u.id and rp.permission_id = p.id)
             or exists (select 1 from bbk_travel.user_permission up
                        where up.user_id = u.id and up.permission_id = p.id and up.effect = 'GRANT'))
        and not exists (select 1 from bbk_travel.user_permission up
                        where up.user_id = u.id and up.permission_id = p.id and up.effect = 'REVOKE')
      order by u.id`.execute(db);
    return rows.map((r) => Number(r.id));
  },

  /**
   * Bước "gửi" đang chạy: chốt phụ thu / bảng giá bậc lúc gửi không phải là sửa báo giá
   * (guard_quotation / guard_quote_child bỏ qua khoá chờ duyệt và tự huỷ duyệt). Hết hiệu lực cuối transaction.
   */
  async markSending(db: Executor) {
    await sql`select set_config('bbk_travel.sending', 'on', true)`.execute(db);
  },
};

export type QuotationApprovalRepository = typeof quotationApprovalRepository;
