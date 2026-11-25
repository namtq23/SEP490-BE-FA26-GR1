import { sql } from 'kysely';
import type { Insertable, Updateable } from 'kysely';
import type {
  TravelGroup,
  GroupGuest,
  InternalVisaRate,
  GroupServiceRequest,
} from '../../db/generated/db.js';
import type { Executor } from '../../db/database.js';
export const operationsRepository = {
  isSeller: (db: Executor, actor: number) =>
    db
      .selectFrom('userRole as ur')
      .innerJoin('role as r', 'r.id', 'ur.roleId')
      .select('r.id')
      .where('ur.userId', '=', actor)
      .where('r.code', '=', 'SALE')
      .executeTakeFirst(),
  async queue(db: Executor, actor: number) {
    return db
      .selectFrom('groupServiceRequest as r')
      .innerJoin('travelGroup as g', 'g.id', 'r.groupId')
      .innerJoin('partnerAgent as p', 'p.id', 'g.partnerAgentId')
      .leftJoin('quotation as q', 'q.id', 'g.quotationId')
      .selectAll('r')
      .select([
        'g.name as groupName',
        'g.startDate',
        'g.endDate',
        'p.name as partnerName',
        'q.quotationNumber',
        'q.versionNumber',
      ])
      .where((eb) =>
        eb.or([
          eb('r.assignedTo', '=', actor),
          // Phiếu mở: mọi nhân viên Xe–Visa đều thấy để nhận việc.
          eb.and([eb('r.assignedTo', 'is', null), eb('r.status', '=', 'SUBMITTED')]),
        ]),
      )
      .where('r.status', '!=', 'DRAFT')
      .orderBy('r.updatedAt', 'desc')
      .execute();
  },
  linkQuote: (
    db: Executor,
    id: number,
    q: { id: number; tourId: number; startDate: string; endDate: string },
  ) =>
    db
      .updateTable('travelGroup')
      .set({ quotationId: q.id, tourId: q.tourId, startDate: q.startDate, endDate: q.endDate })
      .where('id', '=', id)
      .execute(),
  async options(db: Executor, actor: number) {
    return {
      tours: await db
        .selectFrom('tour')
        .select(['id', 'name'])
        .where('createdBy', '=', actor)
        .where('status', '!=', 'ARCHIVED')
        .execute(),
      partners: await db.selectFrom('partnerAgent').select(['id', 'name']).execute(),
      quotations: await db
        .selectFrom('quotation')
        .select([
          'id',
          'quotationNumber',
          'versionNumber',
          'tourId',
          'partnerAgentId',
          'startDate',
          'endDate',
        ])
        .where('createdBy', '=', actor)
        .where('status', '=', 'CONFIRMED')
        .where('deletedAt', 'is', null)
        .execute(),
    };
  },
  staff: (db: Executor) =>
    db
      .selectFrom('appUser as u')
      .innerJoin('userDepartment as ud', 'ud.userId', 'u.id')
      .innerJoin('department as d', 'd.id', 'ud.departmentId')
      .select(['u.id', 'u.employeeCode', 'u.firstName', 'u.lastName'])
      .where('d.code', '=', 'XE_VISA')
      .where('u.status', '=', 'ACTIVE')
      .execute(),
  groups: (db: Executor, actor: number) =>
    db
      .selectFrom('travelGroup as g')
      .innerJoin('tour as t', 't.id', 'g.tourId')
      .innerJoin('partnerAgent as p', 'p.id', 'g.partnerAgentId')
      .leftJoin('quotation as q', 'q.id', 'g.quotationId')
      .selectAll('g')
      .select([
        't.name as tourName',
        'p.name as partnerName',
        'q.quotationNumber',
        'q.versionNumber',
        'q.status as quotationStatus',
      ])
      .where((eb) =>
        eb.or([
          eb('g.sellerId', '=', actor),
          eb.exists(
            eb
              .selectFrom('groupServiceRequest as r')
              .select('r.id')
              .whereRef('r.groupId', '=', 'g.id')
              .where((e) =>
                e.or([
                  e('r.assignedTo', '=', actor),
                  e.and([e('r.assignedTo', 'is', null), e('r.status', '=', 'SUBMITTED')]),
                ]),
              )
              .where('r.status', '!=', 'DRAFT'),
          ),
        ]),
      )
      .orderBy('g.id', 'desc')
      .execute(),
  group: (db: Executor, id: number, lock = false) => {
    const q = db
      .selectFrom('travelGroup as g')
      .innerJoin('tour as t', 't.id', 'g.tourId')
      .innerJoin('partnerAgent as p', 'p.id', 'g.partnerAgentId')
      .leftJoin('quotation as q', 'q.id', 'g.quotationId')
      .selectAll('g')
      .select([
        't.name as tourName',
        'p.name as partnerName',
        'q.quotationNumber',
        'q.versionNumber',
        'q.status as quotationStatus',
      ])
      .where('g.id', '=', id);
    return (lock ? q.forUpdate('g') : q).executeTakeFirst();
  },
  guests: (db: Executor, id: number) =>
    db.selectFrom('groupGuest').selectAll().where('groupId', '=', id).orderBy('id').execute(),
  requests: (db: Executor, id: number) =>
    db.selectFrom('groupServiceRequest').selectAll().where('groupId', '=', id).execute(),
  request: (db: Executor, id: number) =>
    db.selectFrom('groupServiceRequest').selectAll().where('id', '=', id).forUpdate().executeTakeFirst(),
  messages: (db: Executor, ids: number[]) =>
    ids.length
      ? db
          .selectFrom('groupRequestMessage as m')
          .innerJoin('appUser as u', 'u.id', 'm.authorId')
          .selectAll('m')
          .select(['u.firstName', 'u.lastName'])
          .where('m.requestId', 'in', ids)
          .orderBy('m.id')
          .execute()
      : Promise.resolve([]),
  rates: (db: Executor) =>
    db
      .selectFrom('internalVisaRate')
      .selectAll()
      .where('status', '=', 'APPROVED')
      .orderBy('id', 'desc')
      .execute(),
  rate: (db: Executor, id: number) =>
    db.selectFrom('internalVisaRate').selectAll().where('id', '=', id).executeTakeFirst(),
  tour: (db: Executor, id: number) =>
    db.selectFrom('tour').selectAll().where('id', '=', id).executeTakeFirst(),
  quote: (db: Executor, id: number) =>
    db.selectFrom('quotation').selectAll().where('id', '=', id).executeTakeFirst(),
  insertGroup: (db: Executor, input: Insertable<TravelGroup>) =>
    db.insertInto('travelGroup').values(input).returning('id').executeTakeFirstOrThrow(),
  insertGuest: (db: Executor, input: Insertable<GroupGuest>) =>
    db.insertInto('groupGuest').values(input).returning('id').executeTakeFirstOrThrow(),
  insertRate: (db: Executor, input: Insertable<InternalVisaRate>) =>
    db.insertInto('internalVisaRate').values(input).returning('id').executeTakeFirstOrThrow(),
  insertRequest: (db: Executor, input: Insertable<GroupServiceRequest>) =>
    db.insertInto('groupServiceRequest').values(input).returning('id').executeTakeFirstOrThrow(),
  message: (db: Executor, requestId: number, authorId: number, body: string, eventType = 'COMMENT') =>
    db.insertInto('groupRequestMessage').values({ requestId, authorId, body, eventType }).execute(),
  updateRequest: (db: Executor, id: number, input: Updateable<GroupServiceRequest>) =>
    db
      .updateTable('groupServiceRequest')
      .set({ ...input, revision: sql`revision + 1`, updatedAt: new Date() })
      .where('id', '=', id)
      .execute(),
  guestStatus: (db: Executor, id: number, status: string) =>
    db.updateTable('groupGuest').set({ visaStatus: status }).where('id', '=', id).execute(),
  lockRequests: (db: Executor, groupId: number) =>
    db
      .selectFrom('groupServiceRequest')
      .selectAll()
      .where('groupId', '=', groupId)
      .orderBy('id')
      .forUpdate()
      .execute(),
  editGuest: (db: Executor, groupId: number, id: number, input: Updateable<GroupGuest>) =>
    db.updateTable('groupGuest').set(input).where('id', '=', id).where('groupId', '=', groupId).execute(),
  removeGuest: (db: Executor, groupId: number, id: number) =>
    db.deleteFrom('groupGuest').where('id', '=', id).where('groupId', '=', groupId).execute(),
};
