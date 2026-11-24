import type { Executor } from '../../db/database.js';
import { BusinessRuleError, ForbiddenError, NotFoundError } from '../../shared/errors/index.js';
import { operationsRepository as r } from './group-operations.repository.js';
import { groupTransportRepository as repo } from './group-transport.repository.js';
import type { RequestData } from './group-operations.schemas.js';
export async function transportSource(db: Executor, groupId: number) {
  const group = await r.group(db, groupId);
  if (!group) throw new NotFoundError('đoàn', groupId);
  const q = group.quotationId ? await r.quote(db, group.quotationId) : null;
  if (!q || q.createdBy !== group.sellerId || q.status !== 'CONFIRMED' || q.deletedAt || q.archivedAt)
    throw new BusinessRuleError('Đoàn cần liên kết báo giá đã chốt còn hiệu lực của seller');
  const lines = (await repo.lines(db, q.id)).map((line) => {
    const date = line.dayNumber ? new Date(q.startDate + 'T00:00:00Z') : null;
    if (date) date.setUTCDate(date.getUTCDate() + line.dayNumber! - 1);
    return { ...line, serviceDate: date?.toISOString().slice(0, 10) ?? null };
  });
  return {
    quotationId: q.id,
    quotationNumber: q.quotationNumber,
    versionNumber: q.versionNumber,
    passengerCount: q.payingGuestCount + q.focGuestCount,
    lines,
  };
}
export async function transportOptions(db: Executor, actor: number, groupId: number) {
  const group = await r.group(db, groupId);
  if (!group || group.sellerId !== actor || !(await r.isSeller(db, actor))) throw new ForbiddenError();
  return transportSource(db, groupId);
}
export async function snapshotTransport(db: Executor, groupId: number, details: RequestData) {
  const source = await transportSource(db, groupId);
  const assignments = details.transportAssignments;
  if (!assignments.length || new Set(assignments.map((a) => a.quotationItemId)).size !== assignments.length)
    throw new BusinessRuleError('Chọn ít nhất một dòng xe trong báo giá, không chọn trùng dòng');
  const lines = assignments.map((a) => {
    const line = source.lines.find((l) => l.quotationItemId === a.quotationItemId);
    if (!line)
      throw new BusinessRuleError(
        'Dòng xe không thuộc báo giá của đoàn hoặc không nằm trong phương án đang áp dụng',
      );
    return { ...line, ...a };
  });
  return {
    ...details,
    rateId: null,
    guestIds: [],
    passengerCount: source.passengerCount,
    route: [...new Set(lines.map((l) => l.routeName ?? l.name))].join('; '),
    vehicle: [...new Set(lines.map((l) => l.vehicleTypeName ?? l.name))].join('; '),
    transportSource: {
      quotationId: source.quotationId,
      quotationNumber: source.quotationNumber,
      versionNumber: source.versionNumber,
    },
    transportLines: lines,
  };
}
