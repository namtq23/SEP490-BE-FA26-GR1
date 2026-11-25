import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';
import { offsetOf, type PageRequest } from '../../shared/http/pagination.js';
import type { NotificationKind } from './notifications.schemas.js';

/** UC-D08: nhắc Sale khi tour kết thúc từ ngần này ngày mà chưa có feedback. */
export const FEEDBACK_GRACE_DAYS = 3;
/** UC-D08: nhắc nhân viên visa khi đoàn khởi hành trong ngần này ngày mà còn khách chưa xong visa. */
export const VISA_LEAD_DAYS = 7;
/** Trạng thái visa của khách coi là "chưa xong" (chưa có kết quả). */
export const PENDING_VISA_STATUSES = ['MISSING', 'READY', 'PROCESSING'];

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
    await db
      .insertInto('notification')
      .values(rows)
      .onConflict((oc) => oc.doNothing())
      .execute();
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

  // ---- UC-D08: nhắc việc ----

  /** Đoàn đang chạy / chờ feedback của Sale, tour kết thúc từ 3 ngày trước trở về trước, chưa có phản hồi nào. */
  endedWithoutFeedback: (db: Executor, sellerId: number) =>
    db
      .selectFrom('travelGroup as g')
      .innerJoin('quotation as q', 'q.id', 'g.quotationId')
      .select([
        'g.id as groupId',
        'g.name as groupName',
        'q.id',
        'q.quotationNumber',
        'q.versionNumber',
        'g.endDate',
      ])
      .where('g.sellerId', '=', sellerId)
      .where('g.status', 'in', ['RUNNING', 'AWAITING_FEEDBACK'])
      .where('q.deletedAt', 'is', null)
      .where(sql<boolean>`g.end_date <= current_date - ${FEEDBACK_GRACE_DAYS}::int`)
      .where((eb) =>
        eb.not(
          eb.exists(
            eb.selectFrom('quotationFeedback as f').select('f.id').whereRef('f.groupId', '=', 'g.id'),
          ),
        ),
      )
      .execute(),

  /**
   * Đoàn có yêu cầu visa giao cho nhân viên này (chưa xong/huỷ), khởi hành trong VISA_LEAD_DAYS ngày tới,
   * còn khách cần visa mà chưa có kết quả (MISSING/READY/PROCESSING). Bỏ đoàn đã huỷ / hoàn tất.
   */
  groupsWithPendingVisa: (db: Executor, assignedTo: number) =>
    db
      .selectFrom('groupServiceRequest as r')
      .innerJoin('travelGroup as g', 'g.id', 'r.groupId')
      .innerJoin('groupGuest as gg', 'gg.groupId', 'g.id')
      .select((eb) => [
        'g.id as groupId',
        'g.name as groupName',
        'g.startDate as startDate',
        'r.id as requestId',
        eb.fn.countAll<string>().as('pending'),
      ])
      .where('r.kind', '=', 'VISA')
      .where('r.assignedTo', '=', assignedTo)
      .where('r.status', 'not in', ['COMPLETED', 'CANCELLED'])
      .where('g.status', 'not in', ['CANCELLED', 'DONE'])
      .where(
        sql<boolean>`g.start_date >= current_date and g.start_date <= current_date + ${VISA_LEAD_DAYS}::int`,
      )
      .where('gg.needsVisa', '=', true)
      .where('gg.visaStatus', 'in', PENDING_VISA_STATUSES)
      .groupBy(['g.id', 'g.name', 'g.startDate', 'r.id'])
      .execute(),
};

export type NotificationsRepository = typeof notificationsRepository;
