import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
import type { NewNotification } from '../notifications/notifications.repository.js';
import type { PartnerOwnerRepository } from './partner-owner.repository.js';
import type { AssignOwnerBody, BulkTransferBody } from './partner-owner.schemas.js';

export interface PartnerOwnerServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: PartnerOwnerRepository;
  notify: (db: Executor, rows: NewNotification[]) => Promise<void>;
  /** Chi tiết đối tác sau khi gán (partnersService.get), đọc trong cùng transaction. */
  getPartner: (id: number, executor: Executor) => Promise<unknown>;
}

type Partner = { id: number; code: string; name: string; ownerUserId: number | null };
const ref = (id: number | null, name: string | null) => (id ? { id, fullName: name ?? '' } : null);

/**
 * Gán / chuyển sale phụ trách mã khách (Trưởng BP Thị trường, quyền partner.assign).
 * Chuyển giao: lý do bắt buộc, ghi lịch sử (có audit), sale mới thành người cùng sửa các báo giá còn mở
 * (created_by giữ nguyên), báo cho sale mới và sale cũ.
 */
export function createPartnerOwnerService({
  db,
  runInTx,
  repo,
  notify,
  getPartner,
}: PartnerOwnerServiceDeps) {
  async function assertTargetSale(executor: Executor, userId: number) {
    const user = await repo.findUser(executor, userId);
    if (!user) throw new NotFoundError('người dùng', userId);
    if (!user.isSale || user.status !== 'ACTIVE')
      throw new BusinessRuleError('Chỉ giao mã khách cho tài khoản Sale đang hoạt động.');
    return user;
  }

  /** Đổi owner cho các mã khách (đã khoá), ghi lịch sử, chia sẻ báo giá còn mở. Trả số báo giá được chia sẻ. */
  async function transfer(
    trx: Executor,
    actorId: number,
    partners: Partner[],
    toUserId: number,
    reason: string | null,
  ) {
    const ids = partners.map((p) => p.id);
    await repo.setOwner(trx, ids, toUserId);
    const historyIds = await repo.logHistory(
      trx,
      partners.map((p) => ({ partnerAgentId: p.id, fromUserId: p.ownerUserId, toUserId, reason, actorId })),
    );
    const numbers = await repo.openQuotationNumbers(trx, ids, toUserId);
    await repo.shareQuotations(trx, numbers, toUserId, actorId);
    return { historyIds, sharedQuotationCount: numbers.length };
  }

  return {
    assign: (actorId: number, partnerId: number, body: AssignOwnerBody) =>
      runInTx(actorId, async (trx) => {
        const partner = await repo.lockPartner(trx, partnerId);
        if (!partner) throw new NotFoundError('đối tác', partnerId);
        if (partner.ownerUserId === body.userId)
          throw new BusinessRuleError('Sale này đang phụ trách mã khách rồi.');
        if (partner.ownerUserId !== null && !body.reason)
          throw new BusinessRuleError('Nhập lý do khi chuyển mã khách sang sale khác.');
        await assertTargetSale(trx, body.userId);
        const { historyIds } = await transfer(trx, actorId, [partner], body.userId, body.reason);
        const eventId = historyIds[0];
        const label = `Mã khách ${partner.code} – ${partner.name}`;
        const link = `/partners/${partner.id}`;
        const rows: NewNotification[] = [
          {
            recipientId: body.userId,
            kind: 'partner_owner_assigned',
            title: `${label} được giao cho bạn phụ trách`,
            link,
            dedupeKey: `partner_owner_assigned:${partner.id}:${eventId}`,
          },
        ];
        if (partner.ownerUserId !== null) {
          const old = await repo.findUser(trx, partner.ownerUserId);
          if (old?.status === 'ACTIVE')
            rows.push({
              recipientId: old.id,
              kind: 'partner_owner_revoked',
              title: `${label} đã chuyển sang sale khác phụ trách`,
              link: null,
              dedupeKey: `partner_owner_revoked:${partner.id}:${eventId}`,
            });
        }
        await notify(trx, rows);
        return getPartner(partner.id, trx);
      }),

    bulkTransfer: (actorId: number, body: BulkTransferBody) =>
      runInTx(actorId, async (trx) => {
        if (body.fromUserId === body.toUserId)
          throw new BusinessRuleError('Sale nhận phải khác sale đang phụ trách.');
        const from = await repo.findUser(trx, body.fromUserId);
        if (!from) throw new NotFoundError('người dùng', body.fromUserId);
        await assertTargetSale(trx, body.toUserId);
        const partners = await repo.lockOwnedBy(trx, body.fromUserId);
        if (!partners.length) return { transferredCount: 0, sharedQuotationCount: 0 };
        const { historyIds, sharedQuotationCount } = await transfer(
          trx,
          actorId,
          partners,
          body.toUserId,
          body.reason,
        );
        await notify(trx, [
          {
            recipientId: body.toUserId,
            kind: 'partner_owner_assigned',
            title: `Bạn nhận phụ trách ${partners.length} mã khách từ ${from.fullName}`,
            link: '/partners',
            dedupeKey: `partner_owner_bulk:${body.fromUserId}:${historyIds[0]}`,
          },
        ]);
        return { transferredCount: partners.length, sharedQuotationCount };
      }),

    async candidates() {
      const rows = await repo.candidates(db);
      return rows.map((r) => ({ ...r, partnerCount: Number(r.partnerCount ?? 0) }));
    },

    async history(partnerId: number) {
      if (!(await repo.exists(db, partnerId))) throw new NotFoundError('đối tác', partnerId);
      const rows = await repo.history(db, partnerId);
      return rows.map((r) => ({
        id: r.id,
        fromUser: ref(r.fromUserId, r.fromName),
        toUser: ref(r.toUserId, r.toName),
        actor: ref(r.actorId, r.actorName),
        reason: r.reason,
        createdAt: new Date(r.createdAt).toISOString(),
      }));
    },
  };
}

export type PartnerOwnerService = ReturnType<typeof createPartnerOwnerService>;
