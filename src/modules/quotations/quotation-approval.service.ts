import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, ForbiddenError, NotFoundError } from '../../shared/errors/index.js';
import type { NewNotification } from '../notifications/notifications.repository.js';
import { partnerOwnerRepository } from '../partners/partner-owner.repository.js';
import type {
  ApprovalAction,
  ApprovalStatus,
  QuotationApprovalRepository,
} from './quotation-approval.repository.js';
import type { QuotationApprovalEventDto } from './quotation-approval.schemas.js';
import { loadQuotationDetail, type QuotationRepos } from './quotation-detail.js';
import type { SendCheckService } from './quotation-send-check.service.js';

/**
 * Duyệt báo giá tùy chọn (specs/gui-bao-gia-truc-tiep). Sale không có quyền `quotation.send_direct`
 * gửi duyệt → Trưởng BP Thị trường (`quotation.approve`) duyệt / trả về → Sale gửi khách như thường.
 * Sửa bản đã duyệt thì DB tự về NONE (guard_quotation / guard_quote_child).
 */
export interface QuotationApprovalServiceDeps extends QuotationRepos {
  db: Executor;
  runInTx: TxRunner;
  approvals: QuotationApprovalRepository;
  sendCheck: Pick<SendCheckService, 'check'>;
  notify: (db: Executor, rows: NewNotification[]) => Promise<void>;
  /** Sale đang phụ trách mã khách của báo giá (mặc định đọc DB) — người gửi / rút duyệt và nhận kết quả duyệt. */
  ownerOf?: (db: Executor, quotationId: number) => Promise<number | null>;
}

type Locked = NonNullable<Awaited<ReturnType<QuotationApprovalRepository['lock']>>>;

const label = (q: Locked) => `Báo giá ${q.quotationNumber} v${q.versionNumber}`;
const link = (id: number) => `/quotations/${id}`;

export function createQuotationApprovalService(deps: QuotationApprovalServiceDeps) {
  const { db, runInTx, approvals, sendCheck, notify } = deps;
  const ownerOf = deps.ownerOf ?? partnerOwnerRepository.ownerOfQuotation;
  const repos: QuotationRepos = { quotations: deps.quotations, items: deps.items };

  /** Khoá báo giá chưa gửi, kiểm trạng thái duyệt hiện tại, chạy thao tác, ghi lịch sử, trả chi tiết mới. */
  const transition = (
    actorId: number,
    id: number,
    from: ApprovalStatus[],
    action: Exclude<ApprovalAction, 'RESET'>,
    to: ApprovalStatus,
    check: (q: Locked) => void | Promise<void>,
    comment?: string,
    message?: (q: Locked, eventId: number) => NewNotification[] | Promise<NewNotification[]>,
  ) =>
    runInTx(actorId, async (trx) => {
      const q = await approvals.lock(trx, id);
      if (!q) throw new NotFoundError('báo giá', id);
      if (q.sentAt) throw new BusinessRuleError('Báo giá đã gửi khách: không cần duyệt nữa.');
      if (!from.includes(q.approvalStatus as ApprovalStatus))
        throw new BusinessRuleError(stateMessage(q.approvalStatus, action));
      await check(q);
      await approvals.setStatus(trx, id, to);
      const eventId = await approvals.log(trx, id, action, actorId, comment);
      if (message) await notify(trx, await message(q, eventId));
      return loadQuotationDetail(trx, repos, id);
    });

  /** Gửi / rút duyệt: sale đang phụ trách mã khách (specs/truong-bp-sale), không theo người tạo. */
  const ownerOnly = (actorId: number, verb: string) => async (q: Locked) => {
    if ((await ownerOf(db, q.id)) !== actorId)
      throw new ForbiddenError(`Chỉ sale đang phụ trách mã khách được ${verb} báo giá này.`);
  };
  const notOwner = (actorId: number) => (q: Locked) => {
    if (q.createdBy === actorId) throw new ForbiddenError('Không tự duyệt báo giá do chính mình tạo.');
  };
  const toCreator =
    (kind: 'quotation_approved' | 'quotation_rejected', text: string) =>
    async (q: Locked, eventId: number): Promise<NewNotification[]> => [
      {
        // Báo cho sale đang phụ trách mã khách (đã chuyển giao thì là sale mới); mã chưa phân công → người tạo.
        recipientId: (await ownerOf(db, q.id)) ?? q.createdBy,
        kind,
        title: `${label(q)} ${text}`,
        link: link(q.id),
        dedupeKey: `${kind}:${q.id}:${eventId}`,
      },
    ];

  return {
    /** Gửi duyệt: chỉ sale phụ trách mã khách; nội dung phải qua hết kiểm tra trước khi gửi (UC-Q03). */
    submit: (actorId: number, id: number) =>
      transition(
        actorId,
        id,
        ['NONE', 'REJECTED'],
        'SUBMIT',
        'PENDING',
        async (q) => {
          await ownerOnly(actorId, 'gửi duyệt')(q);
          const result = await sendCheck.check(id);
          if (result.blockers.length)
            throw new BusinessRuleError(
              `Chưa gửi duyệt được: ${result.blockers.map((b) => b.message).join('; ')}`,
              { blockers: result.blockers.map((b) => b.code) },
            );
        },
        undefined,
        async (q, eventId) =>
          (await approvals.listApproverIds(db))
            .filter((uid) => uid !== actorId)
            .map((recipientId) => ({
              recipientId,
              kind: 'quotation_approval_requested' as const,
              title: `${label(q)} chờ bạn duyệt trước khi gửi khách`,
              link: link(q.id),
              dedupeKey: `quotation_approval_requested:${q.id}:${eventId}`,
            })),
      ),

    withdraw: (actorId: number, id: number) =>
      transition(actorId, id, ['PENDING'], 'WITHDRAW', 'NONE', ownerOnly(actorId, 'rút yêu cầu duyệt')),

    approve: (actorId: number, id: number, comment?: string) =>
      transition(
        actorId,
        id,
        ['PENDING'],
        'APPROVE',
        'APPROVED',
        notOwner(actorId),
        comment,
        toCreator('quotation_approved', 'đã được duyệt: có thể gửi khách'),
      ),

    reject: (actorId: number, id: number, comment: string) =>
      transition(
        actorId,
        id,
        ['PENDING'],
        'REJECT',
        'REJECTED',
        notOwner(actorId),
        comment,
        toCreator('quotation_rejected', `bị trả về: ${comment}`.slice(0, 250)),
      ),

    async history(id: number): Promise<QuotationApprovalEventDto[]> {
      if (!(await deps.quotations.findById(db, id))) throw new NotFoundError('báo giá', id);
      return (await approvals.list(db, id)).map((r) => ({
        id: r.id,
        action: r.action as QuotationApprovalEventDto['action'],
        comment: r.comment,
        actorId: r.actorId,
        actorName: [r.lastName, r.middleName, r.firstName].filter(Boolean).join(' ') || null,
        at: new Date(r.createdAt).toISOString(),
      }));
    },
  };
}

function stateMessage(current: string, action: string): string {
  if (current === 'PENDING') return 'Báo giá đang chờ duyệt.';
  if (current === 'APPROVED')
    return action === 'SUBMIT' ? 'Báo giá đã được duyệt: có thể gửi khách.' : 'Báo giá đã được duyệt.';
  return 'Báo giá không ở trạng thái chờ duyệt.';
}

export type QuotationApprovalService = ReturnType<typeof createQuotationApprovalService>;
