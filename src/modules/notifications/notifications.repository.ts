import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';
import { offsetOf, type PageRequest } from '../../shared/http/pagination.js';
import type { NotificationKind } from './notifications.schemas.js';

export interface NewNotification {
  recipientId: number;
  kind: NotificationKind;
  title: string;
  link: string | null;
  dedupeKey: string;
}

export const notificationsRepository = {
  /** Chèn các thông báo mới quét được; bỏ qua bản đã có (UNIQUE recipient_id, dedupe_key). */
  async insertScanned(db: Executor, rows: NewNotification[]) {
    if (rows.length === 0) return;
    await db.insertInto('notification').values(rows).onConflict((oc) => oc.doNothing()).execute();
  },

  list: (db: Executor, recipientId: number, p: PageRequest) =>
    db
      .selectFrom('notification')
      .select(['id', 'kind', 'title', 'link', 'readAt', 'createdAt'])
      .where('recipientId', '=', recipientId)
      .orderBy('createdAt', 'desc')
      .orderBy('id', 'desc')
      .limit(p.pageSize)
      .offset(offsetOf(p))
      .execute(),

  count: (db: Executor, recipientId: number) =>
    db
      .selectFrom('notification')
      .select((eb) => eb.fn.countAll<string>().as('total'))
      .where('recipientId', '=', recipientId)
      .executeTakeFirstOrThrow(),

  find: (db: Executor, id: number) =>
    db
      .selectFrom('notification')
      .select(['id', 'recipientId', 'readAt'])
      .where('id', '=', id)
      .executeTakeFirst(),

  markRead: (db: Executor, id: number) =>
    db
      .updateTable('notification')
      .set({ readAt: new Date() })
      .where('id', '=', id)
      .where('readAt', 'is', null)
      .execute(),

  markAllRead: (db: Executor, recipientId: number) =>
    db
      .updateTable('notification')
      .set({ readAt: new Date() })
      .where('recipientId', '=', recipientId)
      .where('readAt', 'is', null)
      .execute(),

  // ---- Dữ liệu quét (UC-Q07): chỉ đọc, giới hạn theo saler đang gọi API ----

  /** Báo giá đã gửi, còn ≤3 ngày tới hạn (và chưa quá hạn). */
  sentQuotationsExpiringSoon: (db: Executor, createdBy: number) =>
    db
      .selectFrom('quotation')
      .select(['id', 'quotationNumber', 'versionNumber', 'validUntil'])
      .where('createdBy', '=', createdBy)
      .where('status', '=', 'SENT')
      .where('deletedAt', 'is', null)
      .where(sql<boolean>`valid_until >= current_date and valid_until <= current_date + 3`)
      .execute(),

  /** Báo giá nháp (DRAFT/READY) của saler, để kiểm lệch quy tắc qua engine giá. */
  draftQuotations: (db: Executor, createdBy: number) =>
    db
      .selectFrom('quotation')
      .select(['id', 'quotationNumber', 'versionNumber'])
      .where('createdBy', '=', createdBy)
      .where('status', 'in', ['DRAFT', 'READY'])
      .where('deletedAt', 'is', null)
      .execute(),

  /** Dòng báo giá nháp dùng giá/hợp đồng NCC sẽ hết hạn trước ngày đi. */
  draftItemsWithExpiringSupplierPrice: (db: Executor, createdBy: number) =>
    db
      .selectFrom('quotationItem as qi')
      .innerJoin('quotation as q', 'q.id', 'qi.quotationId')
      .innerJoin('servicePrice as sp', 'sp.id', 'qi.servicePriceId')
      .leftJoin('priceContract as pc', 'pc.id', 'sp.priceContractId')
      .select([
        'q.id as quotationId',
        'q.quotationNumber as quotationNumber',
        'q.versionNumber as versionNumber',
        'q.startDate as startDate',
        'qi.name as itemName',
        'sp.validTo as servicePriceValidTo',
        'pc.validTo as contractValidTo',
      ])
      .where('q.createdBy', '=', createdBy)
      .where('q.status', 'in', ['DRAFT', 'READY'])
      .where('q.deletedAt', 'is', null)
      .where((eb) =>
        eb.or([eb('sp.validTo', '<', eb.ref('q.startDate')), eb('pc.validTo', '<', eb.ref('q.startDate'))]),
      )
      .execute(),

  /** Phiên bản báo giá của saler đã được khách xác nhận hoặc huỷ. */
  confirmedOrCancelled: (db: Executor, createdBy: number) =>
    db
      .selectFrom('quotation')
      .select(['id', 'quotationNumber', 'versionNumber', 'status', 'confirmedAt', 'cancelledAt'])
      .where('createdBy', '=', createdBy)
      .where('status', 'in', ['CONFIRMED', 'CANCELLED'])
      .where('deletedAt', 'is', null)
      .execute(),
};

export type NotificationsRepository = typeof notificationsRepository;
