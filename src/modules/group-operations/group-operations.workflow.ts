import { BusinessRuleError, ForbiddenError } from '../../shared/errors/index.js';
const transitions: Record<string, string[]> = {
  DRAFT: ['SUBMITTED', 'CANCELLED'],
  SUBMITTED: ['ACCEPTED', 'NEEDS_INFO', 'CANCELLED'],
  ACCEPTED: ['NEEDS_INFO', 'PROCESSING', 'CANCELLED'],
  NEEDS_INFO: ['ACCEPTED', 'CANCELLED'],
  PROCESSING: ['NEEDS_INFO', 'COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};
export function checkTransition(
  from: string,
  to: string,
  seller: boolean,
  staff: boolean,
  confirmed: boolean,
) {
  if (!(transitions[from] ?? []).includes(to)) throw new BusinessRuleError('Chuyển trạng thái không hợp lệ');
  if (to === 'SUBMITTED' || to === 'CANCELLED' ? !seller : !staff)
    throw new ForbiddenError('Thao tác không thuộc trách nhiệm của bạn');
  if (to === 'PROCESSING' && !confirmed)
    throw new BusinessRuleError('Cần seller ghi nhận partner đã xác nhận trước khi thực hiện');
}
