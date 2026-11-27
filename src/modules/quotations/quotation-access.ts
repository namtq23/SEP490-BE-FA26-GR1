import type { Executor } from '../../db/database.js';
import { ForbiddenError, NotFoundError } from '../../shared/errors/index.js';
import { Permission } from '../../shared/permissions.js';
import type { AnyRoute } from '../../shared/http/route.js';
import { quotationCollaboratorsRepository as collaborators } from './quotation-collaborators.repository.js';
import { quotationsRepository } from './quotations.repository.js';

/**
 * Phân quyền báo giá giữa các seller (issue #110):
 * - Người tạo + người được cấp (quotation_collaborator, theo mã báo giá): xem và thao tác.
 * - Seller khác (có `quotation.manage`): không thấy báo giá của người khác ở mọi trạng thái (404),
 *   khớp FE — danh sách seller chỉ gồm báo giá mình tạo + được chia sẻ.
 * - Người chỉ xem (Tổng quản, Quản lý…): xem bản đã gửi; bản DRAFT/READY coi như không tồn tại (404).
 * - Chỉ người tạo: xoá nháp, cấp/thu hồi quyền.
 */
export const PRIVATE_STATUSES = ['DRAFT', 'READY'] as const;

interface AccessHeader {
  id: number;
  quotationNumber: string;
  createdBy: number;
  status: string;
}

/** Seller (có quyền lập báo giá) chỉ thấy báo giá mình tạo hoặc được chia sẻ, mọi trạng thái. */
export const isOwnOnlyViewer = (permissions?: ReadonlySet<string>) =>
  permissions?.has(Permission.QuotationManage) ?? false;

const isPrivate = (status: string) => (PRIVATE_STATUSES as readonly string[]).includes(status);

export async function canManageQuotation(db: Executor, q: AccessHeader, actorId: number) {
  return q.createdBy === actorId || collaborators.isCollaborator(db, q.quotationNumber, actorId);
}

/**
 * Người duyệt (`quotation.approve`, mặc định Tổng quản) thấy bản nháp đã từng gửi duyệt
 * (PENDING / APPROVED / REJECTED) để duyệt và xem lại; nháp chưa gửi duyệt vẫn riêng tư (issue #110).
 */
export const reviewerCanSee = (q: { approvalStatus?: string | null }, isReviewer: boolean) =>
  isReviewer && !!q.approvalStatus && q.approvalStatus !== 'NONE';

export async function assertQuotationVisible(
  db: Executor,
  q: AccessHeader & { approvalStatus?: string | null },
  actorId: number,
  isReviewer = false,
  ownOnly = false,
) {
  const hidden = ownOnly || isPrivate(q.status);
  if (hidden && !reviewerCanSee(q, isReviewer) && !(await canManageQuotation(db, q, actorId)))
    throw new NotFoundError('báo giá', q.id);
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
