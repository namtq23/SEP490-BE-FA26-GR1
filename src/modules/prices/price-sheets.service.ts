import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { toPage } from '../../shared/http/pagination.js';
import { serviceTypeOfCategory, type PriceSheetsRepository } from './price-sheets.repository.js';
import type {
  CreatePriceSheetBody,
  PriceSheetListQuery,
  SaveCellsBody,
} from './price-sheets.schemas.js';

export interface PriceSheetsServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: PriceSheetsRepository;
}

const found = <T>(row: T | undefined, entity: string, id: number): T => {
  if (!row) throw new NotFoundError(entity, id);
  return row;
};

const EDITABLE_STATUSES = ['DRAFT', 'RETURNED'];

/**
 * Bảng giá NCC (hotel/vehicle/restaurant/attraction/visa): header + version + luồng duyệt.
 * Nghiệp vụ lấy đúng theo FE đã có (sheet-status.ts, sheet-progress.ts, price-sheet.mock.ts).
 * "Mục dịch vụ" (room_type/vehicle_route/...) chưa có cột active/sortOrder/code thật trong DB —
 * BE coi mọi mục luôn hoạt động và sắp theo id (xem service-item.types.ts phía FE).
 */
export function createPriceSheetsService(deps: PriceSheetsServiceDeps) {
  const { db, runInTx, repo } = deps;

  async function progressOf(executor: Executor, sheet: { serviceType: string; supplierId: number; id: number }) {
    const [items, segments, cells] = await Promise.all([
      repo.countServiceItems(executor, sheet.serviceType as never, sheet.supplierId),
      repo.listSegments(executor),
      repo.listCells(executor, sheet.id),
    ]);
    const hasPrice = (c: { offerPrice: number | null; commonPrice: number | null }) =>
      (c.offerPrice ?? 0) > 0 || (c.commonPrice ?? 0) > 0;
    const filled = cells.filter(hasPrice).length;
    return { filled, total: items * segments.length };
  }

  async function peopleOf(executor: Executor, ids: (number | null | undefined)[]) {
    const uniqueIds = [...new Set(ids.filter((id): id is number => id != null))];
    const users = await repo.findUserNames(executor, uniqueIds);
    return Object.fromEntries(
      users.map((u) => [String(u.id), [u.firstName, u.middleName, u.lastName].filter(Boolean).join(' ')]),
    );
  }

  async function detailOf(executor: Executor, row: NonNullable<Awaited<ReturnType<typeof repo.findPriceSheetDetail>>>) {
    const [items, segments, cells, history, previous] = await Promise.all([
      repo.listServiceItems(executor, row.serviceType as never, row.supplierId),
      repo.listSegments(executor),
      repo.listCells(executor, row.id),
      repo.listHistory(executor, row.id),
      repo.previousSheet(executor, row.supplierId, row.id, row.seasonStartDate),
    ]);
    const previousDetail = previous
      ? (() => {
          const { effectiveStatus: prevEffectiveStatus, ...prevSheet } = previous;
          return { sheet: { ...prevSheet, status: prevEffectiveStatus }, seasonId: previous.seasonId };
        })()
      : null;
    const previousCells = previous ? await repo.listCells(executor, previous.id) : [];
    const previousResult = previousDetail ? { ...previousDetail, cells: previousCells } : null;
    const {
      supplierCode,
      supplierName,
      contractCode,
      contractStatus,
      contractValidFrom,
      contractValidTo,
      seasonCode,
      seasonName,
      seasonStartDate,
      seasonEndDate,
      effectiveStatus,
      ...sheet
    } = row;
    const people = await peopleOf(executor, [
      sheet.createdBy,
      sheet.submittedBy,
      sheet.approvedBy,
      sheet.returnBy,
      previousResult?.sheet.createdBy,
      previousResult?.sheet.submittedBy,
      previousResult?.sheet.approvedBy,
      previousResult?.sheet.returnBy,
      ...history.map((h) => h.actorId),
    ]);
    return {
      sheet: { ...sheet, status: effectiveStatus },
      items: items.map((i) => ({ ...i, serviceType: row.serviceType })),
      segments,
      cells,
      previous: previousResult,
      history,
      people,
    };
  }

  return {
    async listPriceSheets(query: PriceSheetListQuery) {
      const { rows, total } = await repo.listPriceSheets(db, query);
      const segments = await repo.listSegments(db);
      const pairKey = (r: { serviceType: string; supplierId: number }) => `${r.serviceType}:${r.supplierId}`;
      const pairs = new Map(rows.map((r) => [pairKey(r), r]));
      const counts = new Map<string, number>();
      await Promise.all(
        [...pairs.values()].map(async (r) => {
          counts.set(pairKey(r), await repo.countServiceItems(db, r.serviceType as never, r.supplierId));
        }),
      );
      const items = rows.map((r) => {
        const {
          supplierCode,
          supplierName,
          supplierCountryId,
          contractCode,
          contractStatus,
          seasonName,
          filled,
          effectiveStatus,
          ...sheet
        } = r;
        const total = (counts.get(pairKey(r)) ?? 0) * segments.length;
        return {
          sheet: { ...sheet, status: effectiveStatus },
          supplierName,
          supplierCode,
          supplierCountryId,
          contractCode,
          contractStatus,
          seasonName,
          progress: { filled, total },
        };
      });
      return toPage(items, total, query);
    },

    async getPriceSheet(id: number) {
      const row = found(await repo.findPriceSheetDetail(db, id), 'bảng giá', id);
      return detailOf(db, row);
    },

    createPriceSheet: (actorId: number, input: CreatePriceSheetBody) =>
      runInTx(actorId, async (trx) => {
        const contract = found(
          await trx.selectFrom('priceContract').selectAll().where('id', '=', input.contractId).executeTakeFirst(),
          'hợp đồng',
          input.contractId,
        );
        if (contract.supplierId !== input.supplierId)
          throw new BusinessRuleError('Hợp đồng không thuộc nhà cung cấp này');
        if (contract.validTo < new Date().toISOString().slice(0, 10))
          throw new BusinessRuleError('Hợp đồng đã hết hạn — không tạo được bảng giá');

        const existing = await repo.findActiveSheetFor(trx, input.contractId, input.seasonId);
        if (existing) throw new ConflictError('Đã có bảng giá cho hợp đồng và mùa này');

        const supplier = found(
          await trx.selectFrom('supplier').selectAll().where('id', '=', input.supplierId).executeTakeFirst(),
          'nhà cung cấp',
          input.supplierId,
        );
        const serviceType = serviceTypeOfCategory(supplier.serviceCategory);
        const currencyCode = serviceType === 'restaurant' || serviceType === 'visa' ? 'USD' : 'VND';

        const sheet = await repo.insertPriceSheet(trx, {
          supplierId: input.supplierId,
          priceContractId: input.contractId,
          seasonId: input.seasonId,
          serviceType,
          currencyCode,
          version: 1,
          status: 'DRAFT',
          createdBy: actorId,
        });
        await repo.insertHistory(trx, { priceSheetId: sheet.id, action: 'created', actorId });
        return sheet;
      }),

    saveCells: (actorId: number, id: number, body: SaveCellsBody) =>
      runInTx(actorId, async (trx) => {
        const sheet = found(await repo.findPriceSheet(trx, id), 'bảng giá', id);
        if (!EDITABLE_STATUSES.includes(sheet.status)) throw new ConflictError('Bảng giá đang khoá');

        for (const patch of body.patches) {
          await repo.upsertCell(trx, id, sheet.serviceType as never, patch);
        }
        const action = body.meta?.action ?? 'edited';
        await repo.insertHistory(trx, {
          priceSheetId: id,
          action,
          actorId,
          cellCount: body.patches.length,
          sourceSeasonId: body.meta?.sourceSeasonId ?? null,
          percent: body.meta?.percent ?? null,
        });
        return repo.listCells(trx, id);
      }),

    getSourceCells: (sheetId: number) => repo.listCells(db, sheetId),

    submit: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        const sheet = found(await repo.findPriceSheet(trx, id), 'bảng giá', id);
        if (!EDITABLE_STATUSES.includes(sheet.status)) throw new ConflictError('Bảng giá đang khoá');

        const contract = found(
          await trx
            .selectFrom('priceContract')
            .select(['id', 'validTo'])
            .where('id', '=', sheet.priceContractId)
            .executeTakeFirst(),
          'hợp đồng',
          sheet.priceContractId,
        );
        if (contract.validTo < new Date().toISOString().slice(0, 10))
          throw new BusinessRuleError('Hợp đồng đã hết hạn — chưa gửi duyệt được');

        const progress = await progressOf(trx, sheet);
        if (progress.total === 0) throw new BusinessRuleError('Chưa có mục dịch vụ nào');
        const left = progress.total - progress.filled;
        if (left > 0) throw new BusinessRuleError(`Còn ${left} ô chưa có giá`);

        const resubmit = sheet.status === 'RETURNED';
        const updated = found(
          await repo.updatePriceSheet(trx, id, {
            status: 'PENDING',
            submittedBy: actorId,
            submittedAt: new Date(),
          }),
          'bảng giá',
          id,
        );
        await repo.insertHistory(trx, {
          priceSheetId: id,
          action: resubmit ? 'resubmitted' : 'submitted',
          actorId,
          cellCount: progress.filled,
        });
        return updated;
      }),

    createNewVersion: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        const source = found(await repo.findPriceSheet(trx, id), 'bảng giá', id);
        if (source.status !== 'APPROVED')
          throw new BusinessRuleError('Chỉ tạo phiên bản mới từ bảng giá đã duyệt');

        const sheet = await repo.insertPriceSheet(trx, {
          supplierId: source.supplierId,
          priceContractId: source.priceContractId,
          seasonId: source.seasonId,
          serviceType: source.serviceType,
          currencyCode: source.currencyCode,
          version: source.version + 1,
          previousVersionId: source.id,
          status: 'DRAFT',
          createdBy: actorId,
        });
        await repo.copyCells(trx, source.id, sheet.id);
        await repo.insertHistory(trx, {
          priceSheetId: sheet.id,
          action: 'new_version',
          actorId,
          note: `Từ v${source.version}`,
        });
        return sheet;
      }),

    listCopySources: async (id: number) => {
      const sheet = found(await repo.findPriceSheet(db, id), 'bảng giá', id);
      return repo.listCopySources(db, sheet.supplierId, id);
    },

    history: (id: number) => repo.listHistory(db, id),
  };
}

export type PriceSheetsService = ReturnType<typeof createPriceSheetsService>;
