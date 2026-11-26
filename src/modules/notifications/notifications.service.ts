import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { NotFoundError } from '../../shared/errors/index.js';
import { toPage, type PageRequest } from '../../shared/http/pagination.js';
import type { QuotationPricingService } from '../quotations/quotation-pricing.service.js';
import type { NotificationDto, NotificationKind } from './notifications.schemas.js';
import { notificationsRepository, type NewNotification } from './notifications.repository.js';
import { groupStatusRepository } from '../group-operations/group-status.repository.js';

export interface NotificationsServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  pricing: QuotationPricingService;
}

const linkOf = (quotationId: number) => `/quotes/${quotationId}`;

/**
 * Quét 4 nguồn dữ liệu của saler (UC-Q07) và gom thành bản ghi chờ chèn. Lệch quy tắc giá dùng lại
 * `QuotationPricingService.get()` thay vì tính lại — tránh trùng logic với `GET /pricing`.
 */
async function scanFor(db: Executor, pricing: QuotationPricingService, recipientId: number) {
  const rows: NewNotification[] = [];

  const expiring = await notificationsRepository.sentQuotationsExpiringSoon(db, recipientId);
  for (const q of expiring)
    rows.push({
      recipientId,
      kind: 'quotation_expiring',
      title: `Báo giá ${q.quotationNumber} v${q.versionNumber} sắp hết hạn (${q.validUntil})`,
      link: linkOf(q.id),
      dedupeKey: `quotation_expiring:${q.id}:${q.validUntil}`,
    });

  const drafts = await notificationsRepository.draftQuotations(db, recipientId);
  for (const q of drafts) {
    const { drift } = await pricing.get(q.id);
    if (drift.length === 0) continue;
    rows.push({
      recipientId,
      kind: 'quotation_rule_drift',
      title: `Báo giá ${q.quotationNumber} v${q.versionNumber} lệch so với quy tắc giá hiện tại`,
      link: linkOf(q.id),
      dedupeKey: `quotation_rule_drift:${q.id}`,
    });
  }

  const supplierExpiring = await notificationsRepository.draftItemsWithExpiringSupplierPrice(db, recipientId);
  for (const row of supplierExpiring) {
    const validTo = row.servicePriceValidTo ?? row.contractValidTo;
    rows.push({
      recipientId,
      kind: 'quotation_supplier_price_expiring',
      title: `Báo giá ${row.quotationNumber} v${row.versionNumber}: giá NCC "${row.itemName}" hết hạn (${validTo}) trước ngày đi`,
      link: linkOf(row.quotationId),
      dedupeKey: `quotation_supplier_price_expiring:${row.quotationId}:${row.itemName}`,
    });
  }

  const resolved = await notificationsRepository.confirmedOrCancelled(db, recipientId);
  for (const q of resolved) {
    const kind: NotificationKind = q.status === 'CONFIRMED' ? 'quotation_confirmed' : 'quotation_cancelled';
    const at = q.status === 'CONFIRMED' ? q.confirmedAt : q.cancelledAt;
    rows.push({
      recipientId,
      kind,
      title:
        q.status === 'CONFIRMED'
          ? `Báo giá ${q.quotationNumber} v${q.versionNumber} đã được khách xác nhận`
          : `Báo giá ${q.quotationNumber} v${q.versionNumber} đã bị khách huỷ`,
      link: linkOf(q.id),
      dedupeKey: `${kind}:${q.id}:${at?.toISOString() ?? q.versionNumber}`,
    });
  }

  rows.push(...(await scanReminders(db, recipientId)));
  return rows;
}

/**
 * UC-D08: nhắc việc sau chốt báo giá. Mỗi mốc chỉ nhắc một lần nhờ dedupe key
 * (đổi ngày kết thúc / ngày đi thì nhắc lại).
 */
async function scanReminders(db: Executor, recipientId: number) {
  const rows: NewNotification[] = [];

  await groupStatusRepository.sync(db);
  const ended = await notificationsRepository.endedWithoutFeedback(db, recipientId);
  for (const q of ended)
    rows.push({
      recipientId,
      kind: 'feedback_missing',
      title: `Đoàn ${q.groupName} (${q.quotationNumber} v${q.versionNumber}): tour kết thúc ${q.endDate}, chưa có feedback của khách`,
      link: `/customer-groups?group=${q.groupId}&tab=feedback`,
      dedupeKey: `feedback_missing:${q.id}:${q.endDate}`,
    });

  const groups = await notificationsRepository.groupsWithPendingVisa(db, recipientId);
  for (const g of groups)
    rows.push({
      recipientId,
      kind: 'group_visa_pending',
      title: `${g.groupName} (đi ${g.startDate}): còn ${Number(g.pending)} khách chưa xong visa`,
      link: `/visa-transport?group=${g.groupId}&request=${g.requestId}`,
      dedupeKey: `group_visa_pending:${g.groupId}:${g.startDate}`,
    });

  return rows;
}

export function createNotificationsService({ db, runInTx, pricing }: NotificationsServiceDeps) {
  return {
    /** Quét on-demand (idempotent) rồi trả trang thông báo mới nhất của saler đang gọi. */
    async list(recipientId: number, p: PageRequest) {
      const scanned = await scanFor(db, pricing, recipientId);
      await notificationsRepository.insertScanned(db, scanned);
      const [rows, { total }] = await Promise.all([
        notificationsRepository.list(db, recipientId, p),
        notificationsRepository.count(db, recipientId),
      ]);
      const data: NotificationDto[] = rows.map((r) => ({
        id: r.id,
        kind: r.kind as NotificationKind,
        title: r.title,
        link: r.link,
        read: r.readAt !== null,
        at: r.createdAt.toISOString(),
      }));
      return toPage(data, Number(total), p);
    },

    markRead: (actorId: number, recipientId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        const n = await notificationsRepository.find(trx, id);
        if (!n || n.recipientId !== recipientId) throw new NotFoundError('thông báo', id);
        if (!n.readAt) await notificationsRepository.markRead(trx, id);
      }),

    markAllRead: (actorId: number, recipientId: number) =>
      runInTx(actorId, async (trx) => {
        await notificationsRepository.markAllRead(trx, recipientId);
      }),
  };
}

export type NotificationsService = ReturnType<typeof createNotificationsService>;
