import type { Executor } from '../../db/database.js';
import { ForbiddenError, NotFoundError } from '../../shared/errors/index.js';
import { Permission } from '../../shared/permissions.js';
import type { AnyRoute } from '../../shared/http/route.js';
import { quotationCollaboratorsRepository as collaborators } from './quotation-collaborators.repository.js';
import { quotationsRepository } from './quotations.repository.js';

/**
 * Phân quyền báo giá giữa các seller (issue #110):
 * - Người tạo + người được cấp (quotation_collaborator, theo mã báo giá): xem và thao tác, mọi trạng thái.
 * - Trưởng BP Thị trường (`quotation.approve`): xem mọi báo giá đã gửi; nháp của seller khác chỉ khi đã gửi duyệt
 *   (approval_status ≠ NONE: chờ duyệt / đã duyệt / bị trả về). Nháp chưa gửi duyệt là của riêng seller.
 * - Báo giá đã chốt (CONFIRMED): ai có quyền xem báo giá cũng xem được (dữ liệu cho AI).
 * - Seller khác (`quotation.manage`): ngoài các trường hợp trên thì 404, kể cả bản đã gửi.
 * - Người chỉ xem còn lại (Quản lý…): xem bản đã gửi; DRAFT/READY coi như không tồn tại (404).
 * - Chỉ người tạo: xoá nháp, cấp/thu hồi quyền. Xem không kéo theo quyền sửa.
 */
export const PRIVATE_STATUSES = ['DRAFT', 'READY'] as const;
/** Trạng thái ai cũng xem được (báo giá khách đã chốt). */
export const PUBLIC_STATUSES = ['CONFIRMED'] as const;

interface AccessHeader {
  id: number;
  quotationNumber: string;
  createdBy: number;
  status: string;
  /** NONE | PENDING | APPROVED | REJECTED — nháp đã gửi duyệt thì Trưởng BP Thị trường xem được. */
  approvalStatus?: string;
}

/** Seller (có quyền lập báo giá): chỉ thấy báo giá mình tạo, được chia sẻ, hoặc đã chốt. */
export const isOwnOnlyViewer = (permissions?: ReadonlySet<string>) =>
  permissions?.has(Permission.QuotationManage) ?? false;

const isPrivate = (status: string) => (PRIVATE_STATUSES as readonly string[]).includes(status);

export async function canManageQuotation(db: Executor, q: AccessHeader, actorId: number) {
  return q.createdBy === actorId || collaborators.isCollaborator(db, q.quotationNumber, actorId);
}

const isPublic = (status: string) => (PUBLIC_STATUSES as readonly string[]).includes(status);

/** Nháp đã vào luồng duyệt (gửi duyệt, đã duyệt, bị trả về) — Trưởng BP Thị trường cần mở để duyệt / xem lại. */
const inApprovalFlow = (q: AccessHeader) => (q.approvalStatus ?? 'NONE') !== 'NONE';

/**
 * isReviewer: `quotation.approve` (mặc định Trưởng BP Thị trường) → thấy mọi bản đã gửi + nháp đã gửi duyệt; nháp chưa
 * gửi duyệt của người khác thì 404.
 * ownOnly: seller → bản đã gửi của người khác cũng riêng tư (chỉ bản đã chốt là công khai).
 */
export async function assertQuotationVisible(
  db: Executor,
  q: AccessHeader,
  actorId: number,
  isReviewer = false,
  ownOnly = false,
) {
  if (isPublic(q.status)) return;
  const hidden = isReviewer ? isPrivate(q.status) && !inApprovalFlow(q) : ownOnly || isPrivate(q.status);
  if (hidden && !(await canManageQuotation(db, q, actorId))) throw new NotFoundError('báo giá', q.id);
}

export async function assertQuotationManager(db: Executor, q: AccessHeader, actorId: number) {
  if (!(await canManageQuotation(db, q, actorId)))
    throw new ForbiddenError('Chỉ người tạo hoặc người được cấp quyền mới thao tác được báo giá này.');
}

export function assertQuotationOwner(q: AccessHeader, actorId: number, message: string) {
  if (q.createdBy !== actorId) throw new ForbiddenError(message);
}

/**
 * Bọc mọi route `/quotations/:id…`: báo giá nháp của người khác trả 404 trước khi vào handler,
 * nên mọi endpoint con (giá, email, lịch trình…) đều không lộ nháp, kể cả route thêm sau này.
 * Quyền ghi kiểm tra trong service (assertQuotationManager) để gọi service trực tiếp cũng an toàn.
 */
export function guardQuotationVisibility(db: Executor, routes: AnyRoute[]): AnyRoute[] {
  return routes.map((route) =>
    route.path.startsWith('/quotations/:id')
      ? {
          ...route,
          handler: async (input) => {
            const id = (input.params as { id: number }).id;
            const q = await quotationsRepository.findById(db, id);
            if (q && !q.deletedAt)
              await assertQuotationVisible(
                db,
                q,
                input.user.id,
                input.user.permissions?.has(Permission.QuotationApprove) ?? false,
                isOwnOnlyViewer(input.user.permissions),
              );
            return route.handler(input);
          },
        }
      : route,
  );
}
