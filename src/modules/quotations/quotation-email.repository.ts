import type { Insertable } from 'kysely';
import type { DB, Executor } from '../../db/database.js';

/** UC-Q09: người nhận, người gửi và lịch sử gửi email báo giá. */
export const quotationEmailRepository = {
  recipient: (db: Executor, partnerAgentId: number) =>
    db
      .selectFrom('partnerAgent')
      .select(['name', 'contactName', 'email'])
      .where('id', '=', partnerAgentId)
      .executeTakeFirst(),

  senderEmail: async (db: Executor, userId: number) =>
    (await db.selectFrom('appUser').select('email').where('id', '=', userId).executeTakeFirst())?.email ??
    null,

  async insert(db: Executor, v: Insertable<DB['quotationEmailLog']>): Promise<number> {
    const row = await db.insertInto('quotationEmailLog').values(v).returning('id').executeTakeFirstOrThrow();
    return row.id;
  },

  list: (db: Executor, quotationId: number, id?: number) => {
    let q = db
      .selectFrom('quotationEmailLog as l')
      .innerJoin('appUser as u', 'u.id', 'l.sentBy')
      .select([
        'l.id',
        'l.quotationId',
        'l.sentBy',
        'u.firstName',
        'u.middleName',
        'u.lastName',
        'l.toEmail',
        'l.ccEmails',
        'l.subject',
        'l.language',
        'l.message',
        'l.markedSent',
        'l.sentAt',
      ])
      .where('l.quotationId', '=', quotationId);
    if (id !== undefined) q = q.where('l.id', '=', id);
    return q.orderBy('l.sentAt', 'desc').orderBy('l.id', 'desc').execute();
  },
};

export type QuotationEmailRepository = typeof quotationEmailRepository;
export type QuotationEmailLogRow = Awaited<ReturnType<QuotationEmailRepository['list']>>[number];
