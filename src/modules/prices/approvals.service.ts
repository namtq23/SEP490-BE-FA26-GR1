import type { Executor } from '../../db/database.js';
import { validateTicketPatches } from './ticket-sheet-validation.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { omit } from '../../shared/object.js';
import type { ApprovalsRepository } from './approvals.repository.js';
import type { ApprovalQueueQuery, ApproveBody, ReturnBody } from './approvals.schemas.js';
import { usesMarketSegments, type PriceSheetsRepository } from './price-sheets.repository.js';
import { applyApproval, effectiveRange } from './approve-sheet.js';

export interface ApprovalsServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: ApprovalsRepository;
  priceSheetsRepo: PriceSheetsRepository;
}

const found = <T>(row: T | undefined, entity: string, id: number): T => {
  if (!row) throw new NotFoundError(entity, id);
  return row;
};

/** So lệch giá > 20% so với mùa trước, hoặc giá riêng BBK cao hơn giá chung (xem conflicts.ts phía FE). */
const CONFLICT_THRESHOLD_PCT = 20;

type Cell = {
  serviceItemId: number | null;
  /** NULL với bảng giá nhà hàng — khoá so sánh vẫn ghép được vì cùng chuỗi "null". */
  marketSegmentId: number | null;
  offerPrice: number | null;
  commonPrice: number | null;
};

function netPrice(cell: Cell | undefined): number | null {
  if (!cell) return null;
  const offer = cell.offerPrice ?? null;
  if (offer !== null && offer > 0) return offer;
  const common = cell.commonPrice ?? null;
  return common !== null && common > 0 ? common : null;
}

function countConflicts(cells: Cell[], previousCells: Cell[]): number {
  const prevByKey = new Map(previousCells.map((c) => [`${c.serviceItemId}:${c.marketSegmentId}`, c]));
  let count = 0;
  for (const cell of cells) {
    const now = netPrice(cell);
    const before = netPrice(prevByKey.get(`${cell.serviceItemId}:${cell.marketSegmentId}`));
    let flagged = false;
    if (now !== null && before !== null) {
      const deviationPct = ((now - before) / before) * 100;
      if (Math.abs(deviationPct) > CONFLICT_THRESHOLD_PCT) flagged = true;
    }
    if (cell.offerPrice && cell.commonPrice && cell.offerPrice > cell.commonPrice) flagged = true;
    if (flagged) count += 1;
  }
  return count;
}

/** Cột join trong 1 dòng hàng đợi — tách khỏi khối `sheet` của response. */
const QUEUE_JOIN_COLUMNS = [
  'supplierCode',
  'supplierName',
  'supplierCountryId',
  'contractCode',
  'contractStatus',
  'seasonName',
  'seasonStartDate',
  'filled',
  'effectiveStatus',
] as const;

const nameOf = (u: { firstName: string; middleName: string | null; lastName: string } | undefined) =>
  u ? [u.lastName, u.middleName, u.firstName].filter(Boolean).join(' ') : '';

/** Hàng đợi + duyệt/trả về bảng giá. Duyệt sẽ materialize ô giá đã duyệt thành service_price thật
 * và hết hạn các bảng giá APPROVED khác cùng HĐ x mùa (xem approval.mock.ts phía FE). */
export function createApprovalsService(deps: ApprovalsServiceDeps) {
  const { db, runInTx, repo, priceSheetsRepo } = deps;

  return {
    async queue(filter: ApprovalQueueQuery) {
      const rows = await repo.listPending(db, filter.serviceTypes);
      const segments = await priceSheetsRepo.listSegments(db);
      const pairKey = (r: { serviceType: string; supplierId: number }) => `${r.serviceType}:${r.supplierId}`;
      const pairs = new Map(rows.map((r) => [pairKey(r), r]));
      const counts = new Map<string, number>();
      await Promise.all(
        [...pairs.values()].map(async (r) => {
          counts.set(
            pairKey(r),
            await priceSheetsRepo.countServiceItems(db, r.serviceType as never, r.supplierId),
          );
        }),
      );

      return Promise.all(
        rows.map(async (r) => {
          const [cells, previous, submitter] = await Promise.all([
            priceSheetsRepo.listCells(db, r.id),
            priceSheetsRepo.previousSheet(db, r.supplierId, r.id, r.seasonStartDate),
            repo.findUser(db, r.submittedBy ?? r.createdBy),
          ]);
          const previousCells = previous ? await priceSheetsRepo.listCells(db, previous.id) : [];
          // Nhà hàng: một suất ăn = một ô, không nhân với số phân khúc (xem usesMarketSegments).
          const columns = usesMarketSegments(r.serviceType as never) ? segments.length : 1;
          const total = (counts.get(pairKey(r)) ?? 0) * columns;
          return {
            sheet: { ...omit(r, QUEUE_JOIN_COLUMNS), status: r.effectiveStatus },
            supplierName: r.supplierName,
            supplierCode: r.supplierCode,
            supplierCountryId: r.supplierCountryId,
            contractCode: r.contractCode,
            contractStatus: r.contractStatus,
            seasonName: r.seasonName,
            progress: { filled: r.filled, total },
            submitterName: nameOf(submitter),
            conflictCount: countConflicts(cells, previousCells),
          };
        }),
      );
    },

    approve: (actorId: number, id: number, input: ApproveBody) =>
      runInTx(actorId, async (trx) => {
        const sheet = found(await priceSheetsRepo.findPriceSheet(trx, id), 'bảng giá', id);
        if (sheet.status !== 'PENDING') throw new ConflictError('Bảng giá không ở trạng thái chờ duyệt');

        const contract = found(
          await priceSheetsRepo.findContractRange(trx, sheet.priceContractId),
          'hợp đồng',
          sheet.priceContractId,
        );
        const season = found(
          await priceSheetsRepo.findSeasonRange(trx, sheet.seasonId),
          'mùa',
          sheet.seasonId,
        );
        if (sheet.serviceType === 'attraction') {
          const cells = await priceSheetsRepo.listCells(trx, id);
          await validateTicketPatches(
            trx,
            sheet,
            cells.map((c) => ({ ...c, serviceItemId: c.ticketTypeId ?? 0 })),
            priceSheetsRepo,
            true,
          );
        }
        const { from, to } = effectiveRange(contract, season);
        if (from > to) throw new BusinessRuleError('Hợp đồng và mùa không có khoảng hiệu lực giao nhau');
        if (input.effectiveFrom < from || input.effectiveTo > to || input.effectiveTo < input.effectiveFrom)
          throw new BusinessRuleError(`Hiệu lực phải nằm trong ${from} – ${to}`);

        const updated = await applyApproval(
          trx,
          {
            sheet,
            actorId,
            effectiveFrom: input.effectiveFrom,
            effectiveTo: input.effectiveTo,
            note: input.note ?? null,
          },
          { priceSheets: priceSheetsRepo, approvals: repo },
        );
        return found(updated, 'bảng giá', id);
      }),

    returnSheet: (actorId: number, id: number, input: ReturnBody) =>
      runInTx(actorId, async (trx) => {
        const sheet = found(await priceSheetsRepo.findPriceSheet(trx, id), 'bảng giá', id);
        if (sheet.status !== 'PENDING') throw new ConflictError('Bảng giá không ở trạng thái chờ duyệt');

        const updated = found(
          await priceSheetsRepo.updatePriceSheet(trx, id, {
            status: 'RETURNED',
            returnReason: input.reason,
            returnNote: input.note,
            returnBy: actorId,
            returnAt: new Date(),
          }),
          'bảng giá',
          id,
        );
        await priceSheetsRepo.insertHistory(trx, {
          priceSheetId: id,
          action: 'returned',
          actorId,
          reason: input.reason,
          note: input.note,
          cellCount: input.flaggedCellIds.length,
        });
        return updated;
      }),
  };
}

export type ApprovalsService = ReturnType<typeof createApprovalsService>;
