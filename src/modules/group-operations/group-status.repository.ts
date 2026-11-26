import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';

/** Vòng đời đoàn: mọi thay đổi trạng thái đi qua hàm DB (kiểm tra thứ tự, lý do, ghi lịch sử). */
export const groupStatusRepository = {
  /** Tự chuyển theo ngày (Chuẩn bị → Đang chạy → Chờ feedback). Gọi trước khi đọc trạng thái đoàn. */
  async sync(db: Executor): Promise<number> {
    const { rows } = await sql<{ n: number }>`select bbk_travel.sync_travel_group_status() as n`.execute(db);
    return rows[0]?.n ?? 0;
  },

  async set(db: Executor, groupId: number, to: string, reason: string | null, actorId: number) {
    await sql`select bbk_travel.set_travel_group_status(${groupId}, ${to}, ${reason}, ${actorId})`.execute(
      db,
    );
  },

  hasFeedback: async (db: Executor, groupId: number) =>
    !!(await db
      .selectFrom('quotationFeedback')
      .select('id')
      .where('groupId', '=', groupId)
      .limit(1)
      .executeTakeFirst()),

  history: (db: Executor, groupId: number) =>
    db
      .selectFrom('groupStatusHistory as h')
      .leftJoin('appUser as u', 'u.id', 'h.actorId')
      .select([
        'h.id',
        'h.fromStatus',
        'h.toStatus',
        'h.reason',
        'h.actorId',
        'h.createdAt',
        sql<string | null>`nullif(concat_ws(' ', u.last_name, u.middle_name, u.first_name), '')`.as(
          'actorName',
        ),
      ])
      .where('h.groupId', '=', groupId)
      .orderBy('h.createdAt', 'desc')
      .orderBy('h.id', 'desc')
      .execute(),
};
