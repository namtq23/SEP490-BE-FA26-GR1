import type { Executor } from '../../../db/database.js';

/** BE-AIT-12: cặp thị trường lưu một lần (a < b), đọc theo cả hai chiều. */
export const marketAffinityRepository = {
  async list(db: Executor) {
    const rows = await db
      .selectFrom('marketAffinity as f')
      .innerJoin('marketSegment as a', 'a.id', 'f.marketA')
      .innerJoin('marketSegment as b', 'b.id', 'f.marketB')
      .select([
        'f.id',
        'f.weight',
        'f.updatedAt',
        'a.id as aId',
        'a.name as aName',
        'b.id as bId',
        'b.name as bName',
      ])
      .orderBy('a.name')
      .orderBy('b.name')
      .execute();
    return rows.map((r) => ({
      id: Number(r.id),
      weight: Number(r.weight),
      updatedAt: r.updatedAt,
      marketA: { id: Number(r.aId), name: r.aName },
      marketB: { id: Number(r.bId), name: r.bName },
    }));
  },
  /** Thị trường gần với `marketSegmentId` và trọng số. */
  async forMarket(db: Executor, marketSegmentId: number) {
    const rows = await db
      .selectFrom('marketAffinity')
      .select(['marketA', 'marketB', 'weight'])
      .where((eb) => eb.or([eb('marketA', '=', marketSegmentId), eb('marketB', '=', marketSegmentId)]))
      .execute();
    return rows.map((r) => ({
      marketSegmentId: Number(r.marketA) === marketSegmentId ? Number(r.marketB) : Number(r.marketA),
      weight: Number(r.weight),
    }));
  },
  async marketsExist(db: Executor, ids: number[]) {
    const rows = await db.selectFrom('marketSegment').select('id').where('id', 'in', ids).execute();
    return rows.length === new Set(ids).size;
  },
  async upsert(db: Executor, row: { marketAId: number; marketBId: number; weight: number; actorId: number }) {
    return db
      .insertInto('marketAffinity')
      .values({
        marketA: row.marketAId,
        marketB: row.marketBId,
        weight: row.weight,
        updatedBy: row.actorId,
      })
      .onConflict((oc) =>
        oc.columns(['marketA', 'marketB']).doUpdateSet({
          weight: row.weight,
          updatedBy: row.actorId,
          updatedAt: new Date().toISOString(),
        }),
      )
      .returning('id')
      .executeTakeFirstOrThrow();
  },
  async remove(db: Executor, id: number) {
    const r = await db.deleteFrom('marketAffinity').where('id', '=', id).executeTakeFirst();
    return Number(r.numDeletedRows) > 0;
  },
};
