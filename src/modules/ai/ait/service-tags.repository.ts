import type { Executor } from '../../../db/database.js';
import type { TagTarget } from './service-tags.schemas.js';

const tables = {
  RESTAURANT: 'restaurant',
  MENU_PACKAGE: 'menuPackage',
  ATTRACTION: 'attraction',
  HOTEL: 'hotel',
} as const;
export const serviceTagsRepository = {
  targetExists: async (db: Executor, target: TagTarget) =>
    !!(await db
      .selectFrom(tables[target.targetType])
      .select('id')
      .where('id', '=', target.targetId)
      .executeTakeFirst()),
  list: (db: Executor, target: TagTarget) =>
    db
      .selectFrom('serviceTag')
      .selectAll()
      .where('targetType', '=', target.targetType)
      .where('targetId', '=', target.targetId)
      .orderBy('id')
      .execute(),
  find: (db: Executor, id: number) =>
    db.selectFrom('serviceTag').selectAll().where('id', '=', id).executeTakeFirst(),
  async add(
    db: Executor,
    target: TagTarget,
    row: {
      tag: string;
      source: string;
      status: string;
      evidence?: string | null;
      decidedBy?: number;
      decidedAt?: Date;
    },
  ) {
    let q = db
      .insertInto('serviceTag')
      .values({ evidence: null, decidedBy: null, decidedAt: null, ...target, ...row });
    q =
      row.source === 'MANUAL'
        ? q.onConflict((oc) => oc.columns(['targetType', 'targetId', 'tag']).doUpdateSet(row))
        : q.onConflict((oc) => oc.columns(['targetType', 'targetId', 'tag']).doNothing());
    return q.returningAll().executeTakeFirst();
  },
  review: (db: Executor, id: number, status: string, actorId: number) =>
    db
      .updateTable('serviceTag')
      .set({ status, decidedBy: actorId, decidedAt: new Date() })
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirstOrThrow(),
  restaurant: (db: Executor, id: number) =>
    db.selectFrom('restaurant').select(['id', 'name', 'cuisineType']).where('id', '=', id).executeTakeFirst(),
  menus: (db: Executor, restaurantId: number) =>
    db
      .selectFrom('menuPackage')
      .select(['name', 'menuContent', 'menuItems'])
      .where('restaurantId', '=', restaurantId)
      .where('isActive', '=', true)
      .execute(),
  /** A strong contradictory signal proposes withdrawing a confirmed dietary tag; a human must decide. */
  async suggestWithdrawals(db: Executor, restaurantIds: number[]) {
    for (const id of restaurantIds) {
      const stat = await db
        .selectFrom('marketPreferenceStat')
        .select(['topFeedbackIds'])
        .where('targetType', '=', 'RESTAURANT')
        .where('targetId', '=', id)
        .where('aspect', '=', 'FOOD_DIETARY')
        .where('confidence', '=', 'STRONG')
        .where('score', '<', 0)
        .executeTakeFirst();
      if (!stat) continue;
      await db
        .updateTable('serviceTag')
        .set({
          source: 'FEEDBACK',
          evidence: `Đề xuất bỏ nhãn: phản hồi ${stat.topFeedbackIds.join(', ')} mâu thuẫn khả năng phục vụ món chay; quản lý cần loại nhãn nếu xác minh đúng.`,
        })
        .where('targetType', '=', 'RESTAURANT')
        .where('targetId', '=', id)
        .where('tag', '=', 'VEGETARIAN_OK')
        .where('status', '=', 'CONFIRMED')
        .execute();
    }
  },
};
