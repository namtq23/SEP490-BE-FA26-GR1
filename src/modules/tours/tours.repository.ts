import { randomUUID } from 'node:crypto';
import type { Executor } from '../../db/database.js';
import { offsetOf } from '../../shared/http/pagination.js';
import type { CreateTour, TourQuery, UpdateTour } from './tours.schemas.js';

const ownTemplates = (db: Executor, actorId: number) =>
  db
    .selectFrom('tour as t')
    .where('t.createdBy', '=', actorId)
    .where((eb) =>
      eb.not(eb.exists(eb.selectFrom('quotation as q').select('q.id').whereRef('q.tourId', '=', 't.id'))),
    );

export const toursRepository = {
  async list(db: Executor, actorId: number, query: TourQuery) {
    let base = ownTemplates(db, actorId);
    if (query.search)
      base = base.where((eb) =>
        eb.or([eb('t.name', 'ilike', `%${query.search}%`), eb('t.code', 'ilike', `%${query.search}%`)]),
      );
    if (query.durationDays) base = base.where('t.durationDays', '=', query.durationDays);
    const [rows, count] = await Promise.all([
      base
        .selectAll('t')
        .select((eb) =>
          eb
            .selectFrom('tourDay as d')
            .select((sub) => sub.fn.countAll<number>().as('n'))
            .whereRef('d.tourId', '=', 't.id')
            .where((sub) =>
              sub.or([
                sub('d.description', 'is not', null),
                sub.exists(
                  sub.selectFrom('tourItem as i').select('i.id').whereRef('i.tourDayId', '=', 'd.id'),
                ),
              ]),
            )
            .as('plannedDayCount'),
        )
        .orderBy('t.id', 'desc')
        .limit(query.pageSize)
        .offset(offsetOf(query))
        .execute(),
      base.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
    ]);
    return {
      rows: rows.map((r) => ({ ...r, plannedDayCount: Number(r.plannedDayCount) })),
      total: Number(count.total),
    };
  },
  find: (db: Executor, actorId: number, id: number) =>
    ownTemplates(db, actorId).selectAll('t').where('t.id', '=', id).executeTakeFirst(),
  lock: (db: Executor, id: number) =>
    db.selectFrom('tour').select('id').where('id', '=', id).forUpdate().executeTakeFirst(),
  async days(db: Executor, tourId: number) {
    const days = await db
      .selectFrom('tourDay')
      .selectAll()
      .where('tourId', '=', tourId)
      .orderBy('dayNumber')
      .execute();
    if (!days.length) return [];
    const items = await db
      .selectFrom('tourItem')
      .selectAll()
      .where(
        'tourDayId',
        'in',
        days.map((d) => d.id),
      )
      .orderBy('itemOrder')
      .execute();
    return days.map((d) => ({ ...d, items: items.filter((i) => i.tourDayId === d.id) }));
  },
  async create(db: Executor, actorId: number, input: CreateTour) {
    const row = await db
      .insertInto('tour')
      .values({
        code: `T-${randomUUID().slice(0, 18)}`,
        name: input.name,
        durationDays: input.durationDays,
        createdBy: actorId,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await db
      .insertInto('tourDay')
      .values(
        input.dayTitles.map((title, index) => ({
          tourId: row.id,
          dayNumber: index + 1,
          title: title || null,
        })),
      )
      .execute();
    return row.id;
  },
  update: (db: Executor, id: number, input: UpdateTour) =>
    db.updateTable('tour').set(input).where('id', '=', id).execute(),
  async resize(db: Executor, tourId: number, previous: number, next: number) {
    if (next < previous)
      await db.deleteFrom('tourDay').where('tourId', '=', tourId).where('dayNumber', '>', next).execute();
    if (next > previous)
      await db
        .insertInto('tourDay')
        .values(
          Array.from({ length: next - previous }, (_, i) => ({
            tourId,
            dayNumber: previous + i + 1,
          })),
        )
        .execute();
  },
};
export type ToursRepository = typeof toursRepository;
