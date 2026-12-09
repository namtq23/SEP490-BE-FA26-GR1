import type { Executor } from '../../db/database.js';
import { BusinessRuleError, ForbiddenError } from '../../shared/errors/index.js';
import { Permission } from '../../shared/permissions.js';
import { partnerOwnerRepository } from './partner-owner.repository.js';

/**
 * Quyền theo sale phụ trách mã khách (specs/truong-bp-sale §5).
 * - Sale (quotation.manage, không có partner.view_all): chỉ thấy mã khách mình phụ trách và yêu cầu tour của chúng.
 * - Trưởng BP Thị trường (partner.view_all) và người chỉ xem khác (nhân viên giá, Tổng quản…): thấy tất cả.
 * - Tạo yêu cầu tour / báo giá mới cho một mã khách: chỉ sale đang phụ trách mã đó.
 */
export interface PartnerViewer {
  id: number;
  permissions?: ReadonlySet<string>;
}

/** Bộ lọc theo sale phụ trách: số = owner_user_id, 'unassigned' = chưa phân công, undefined = không lọc. */
export type OwnerFilter = number | 'unassigned' | undefined;

export const seesOwnPartnersOnly = (viewer: PartnerViewer) =>
  (viewer.permissions?.has(Permission.QuotationManage) ?? false) &&
  !(viewer.permissions?.has(Permission.PartnerViewAll) ?? false);

/** Sale luôn bị ép về mã của mình; người xem tất cả thì theo `owner` trên query (me | unassigned | id). */
export function ownerFilter(viewer: PartnerViewer, requested?: string): OwnerFilter {
  if (seesOwnPartnersOnly(viewer)) return viewer.id;
  if (!requested) return undefined;
  if (requested === 'me') return viewer.id;
  if (requested === 'unassigned') return 'unassigned';
  return Number(requested);
}

/** Người được xem mã khách có owner `ownerUserId` không (dùng cho GET/PATCH theo id → 404 nếu không). */
export const canSeePartner = (viewer: PartnerViewer, ownerUserId: number | null) =>
  !seesOwnPartnersOnly(viewer) || ownerUserId === viewer.id;

/** Chặn tạo yêu cầu tour / báo giá mới cho mã khách không do người tạo phụ trách. */
export async function assertCanQuoteFor(db: Executor, partnerAgentId: number, actorId: number) {
  const partner = await partnerOwnerRepository.ownerOf(db, partnerAgentId);
  if (!partner) throw new BusinessRuleError('Đối tác không tồn tại.');
  if (partner.ownerUserId === null)
    throw new ForbiddenError('Mã khách chưa có sale phụ trách: nhờ Trưởng BP Thị trường phân công trước.');
  if (partner.ownerUserId !== actorId) throw new ForbiddenError('Mã khách này do sale khác phụ trách.');
}

export type AssertCanQuoteFor = typeof assertCanQuoteFor;
