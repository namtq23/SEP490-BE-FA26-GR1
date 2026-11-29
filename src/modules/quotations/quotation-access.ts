import type { Executor } from '../../db/database.js';
import { ForbiddenError, NotFoundError } from '../../shared/errors/index.js';
import { Permission } from '../../shared/permissions.js';
import type { AnyRoute } from '../../shared/http/route.js';
import { partnerOwnerRepository } from '../partners/partner-owner.repository.js';
import { quotationsRepository } from './quotations.repository.js';

/**
 * Phân quyền báo giá theo SALE PHỤ TRÁCH MÃ KHÁCH (specs/truong-bp-sale, chốt 29/11/2026):
 * - Sale đang phụ trách mã khách của báo giá: xem và thao tác mọi báo giá của mã đó, mọi trạng thái — kể cả
 *   báo giá do sale trước tạo. Người tạo (created_by) chỉ còn là thông tin lịch sử.
 * - Sale khác (`quotation.manage`): không thấy báo giá của nhau ở bất kỳ trạng thái nào (404), kể cả bản đã chốt.
 *   Đã bỏ chia sẻ báo giá (quotation_collaborator): muốn người khác làm thì Trưởng BP chuyển mã khách.
 * - Trưởng BP Thị trường (`quotation.approve`): xem mọi bản đã gửi + nháp đã vào luồng duyệt; nháp chưa gửi duyệt
 *   là của riêng sale.
 * - Người chỉ xem còn lại (Quản lý, Tổng quản…): xem bản đã gửi; DRAFT/READY coi như không tồn tại (404).
 */
export const PRIVATE_STATUSES = ['DRAFT', 'READY'] as const;

interface AccessHeader {
  id: number;
  status: string;
  /** NONE | PENDING | APPROVED | REJECTED — nháp đã gửi duyệt thì Trưởng BP Thị trường xem được. */
  approvalStatus?: string;
}

/** Sale (có quyền lập báo giá): chỉ thấy báo giá của mã khách mình đang phụ trách. */
export const isOwnOnlyViewer = (permissions?: ReadonlySet<string>) =>
  permissions?.has(Permission.QuotationManage) ?? false;

const isPrivate = (status: string) => (PRIVATE_STATUSES as readonly string[]).includes(status);

/** Người thao tác là sale đang phụ trách mã khách của báo giá. */
export async function canManageQuotation(db: Executor, q: Pick<AccessHeader, 'id'>, actorId: number) {
  return (await partnerOwnerRepository.ownerOfQuotation(db, q.id)) === actorId;
}

/** Nháp đã vào luồng duyệt (gửi duyệt, đã duyệt, bị trả về) — Trưởng BP Thị trường cần mở để duyệt / xem lại. */
const inApprovalFlow = (q: AccessHeader) => (q.approvalStatus ?? 'NONE') !== 'NONE';

/**
 * isReviewer: `quotation.approve` → thấy mọi bản đã gửi + nháp đã gửi duyệt.
 * ownOnly: sale → chỉ báo giá của mã khách mình phụ trách, mọi trạng thái.
 */
export async function assertQuotationVisible(
  db: Executor,
  q: AccessHeader,
  actorId: number,
  isReviewer = false,
  ownOnly = false,
) {
  const hidden = isReviewer ? isPrivate(q.status) && !inApprovalFlow(q) : ownOnly || isPrivate(q.status);
  if (hidden && !(await canManageQuotation(db, q, actorId))) throw new NotFoundError('báo giá', q.id);
}

export async function assertQuotationManager(db: Executor, q: Pick<AccessHeader, 'id'>, actorId: number) {
  if (!(await canManageQuotation(db, q, actorId)))
    throw new ForbiddenError('Chỉ sale đang phụ trách mã khách này mới thao tác được báo giá.');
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
