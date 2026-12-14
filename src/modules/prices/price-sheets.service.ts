import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { toPage } from '../../shared/http/pagination.js';
import { omit } from '../../shared/object.js';
import { validateTicketPatches } from './ticket-sheet-validation.js';
import { validateRestaurantPatches } from './restaurant-sheet-validation.js';
import { fillVehicleTypes } from './vehicle-sheet-validation.js';
import {
  serviceTypeOfCategory,
  usesMarketSegments,
  type PriceSheetsRepository,
  type PriceSheetServiceType,
} from './price-sheets.repository.js';
import { supplierDocJobs } from '../ai/sources/supplier-doc-jobs.js';
import { applyApproval, effectiveRange } from './approve-sheet.js';
import type { ApprovalsRepository } from './approvals.repository.js';
import type {
  CreatePriceSheetBody,
  PriceSheetListQuery,
  SaveCellsBody,
  UpdatePriceSheetBody,
} from './price-sheets.schemas.js';

export interface PriceSheetsServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: PriceSheetsRepository;
  /** Chỉ dùng cho luồng gửi thẳng (người gửi có quyền price_sheet.submit_direct). */
  approvalsRepo: ApprovalsRepository;
}

const found = <T>(row: T | undefined, entity: string, id: number): T => {
  if (!row) throw new NotFoundError(entity, id);
  return row;
};

const EDITABLE_STATUSES = ['DRAFT', 'RETURNED'];

/** Các cột join trong 1 dòng truy vấn chi tiết — tách khỏi khối `sheet` của response. */
const DETAIL_JOIN_COLUMNS = [
  'supplierCode',
  'supplierName',
  'contractCode',
  'contractStatus',
  'contractValidFrom',
  'contractValidTo',
  'seasonCode',
  'seasonName',
  'seasonStartDate',
  'seasonEndDate',
  'effectiveStatus',
] as const;

/** Cột join trong 1 dòng danh sách — tách khỏi khối `sheet` của response. */
const LIST_JOIN_COLUMNS = [
  'supplierCode',
  'supplierName',
  'supplierCountryId',
  'contractCode',
  'contractStatus',
  'addendumNumber',
  'addendumVersion',
  'seasonName',
  'filled',
  'effectiveStatus',
] as const;

/** `PL-02 · v3` — nhãn cho biết bảng giá thuộc đợt offer nào của HĐ nguyên tắc. */
const addendumLabel = (r: { addendumNumber: string | null; addendumVersion: number | null }) =>
  r.addendumNumber ? `${r.addendumNumber} · v${r.addendumVersion}` : null;

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());

/**
 * Bảng giá NCC (hotel/vehicle/restaurant/attraction/visa): header + version + luồng duyệt.
 * Nghiệp vụ lấy đúng theo FE đã có (sheet-status.ts, sheet-progress.ts, price-sheet.mock.ts).
 * "Mục dịch vụ" (room_type/vehicle_route/...) sắp theo id; chỉ mục đang bán (is_active) phải nhập giá —
 * ô của mục đã ngừng bán giữ lại cho lịch sử, không tính vào tiến độ và không chặn gửi duyệt.
 */
export function createPriceSheetsService(deps: PriceSheetsServiceDeps) {
  const { db, runInTx, repo, approvalsRepo } = deps;

  async function progressOf(
    executor: Executor,
    sheet: { serviceType: string; supplierId: number; id: number },
  ) {
    const [items, segments, cells] = await Promise.all([
      repo.listServiceItems(executor, sheet.serviceType as never, sheet.supplierId),
      repo.listSegments(executor),
      repo.listCells(executor, sheet.id),
    ]);
    const active = new Set(items.map((i) => i.id));
    const hasPrice = (c: { offerPrice: number | null; commonPrice: number | null }) =>
      (c.offerPrice ?? 0) > 0 || (c.commonPrice ?? 0) > 0;
    const filled = cells.filter((c) => hasPrice(c) && active.has(Number(c.serviceItemId))).length;
    // Nhà hàng: một suất ăn = một ô, không nhân với số phân khúc (xem usesMarketSegments).
    const columns = usesMarketSegments(sheet.serviceType as never) ? segments.length : 1;
    return { filled, total: items.length * columns };
  }

  async function peopleOf(executor: Executor, ids: (number | null | undefined)[]) {
    const uniqueIds = [...new Set(ids.filter((id): id is number => id != null))];
    const users = await repo.findUserNames(executor, uniqueIds);
    return Object.fromEntries(
      users.map((u) => [String(u.id), [u.firstName, u.middleName, u.lastName].filter(Boolean).join(' ')]),
    );
  }

  async function detailOf(
    executor: Executor,
    row: NonNullable<Awaited<ReturnType<typeof repo.findPriceSheetDetail>>>,
  ) {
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
    const sheet = omit(row, DETAIL_JOIN_COLUMNS);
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
      sheet: { ...sheet, status: row.effectiveStatus },
      items: items.map((i) => ({ ...i, serviceType: row.serviceType })),
      segments,
      cells,
      previous: previousResult,
      history,
      people,
    };
  }

  return {
    async listPriceSheets(query: PriceSheetListQuery, allowedTypes: PriceSheetServiceType[] | null = null) {
      const { rows, total } =
        allowedTypes === null
          ? await repo.listPriceSheets(db, query)
          : await repo.listPriceSheetsForTypes(db, query, allowedTypes);
      const segments = await repo.listSegments(db);
      const pairKey = (r: { serviceType: string; supplierId: number }) => `${r.serviceType}:${r.supplierId}`;
      const pairs = new Map(rows.map((r) => [pairKey(r), r]));
      const counts = new Map<string, number>();
      await Promise.all(
        [...pairs.values()].map(async (r) => {
          counts.set(pairKey(r), await repo.countServiceItems(db, r.serviceType as never, r.supplierId));
        }),
      );
      const items = rows.map((r) => ({
        sheet: { ...omit(r, LIST_JOIN_COLUMNS), status: r.effectiveStatus },
        supplierName: r.supplierName,
        supplierCode: r.supplierCode,
        supplierCountryId: r.supplierCountryId,
        contractCode: r.contractCode,
        contractStatus: r.contractStatus,
        addendumLabel: addendumLabel(r),
        seasonName: r.seasonName,
        // Nhà hàng: một suất ăn = một ô, không nhân với số phân khúc (xem usesMarketSegments).
        progress: {
          filled: r.filled,
          total:
            (counts.get(pairKey(r)) ?? 0) *
            (usesMarketSegments(r.serviceType as never) ? segments.length : 1),
        },
      }));
      return toPage(items, total, query);
    },

    async getPriceSheet(id: number) {
      const row = found(await repo.findPriceSheetDetail(db, id), 'bảng giá', id);
      return detailOf(db, row);
    },

    createPriceSheet: (actorId: number, input: CreatePriceSheetBody) =>
      runInTx(actorId, async (trx) => {
        const contract = found(
          await repo.findContractRange(trx, input.contractId),
          'hợp đồng',
          input.contractId,
        );
        if (contract.supplierId !== input.supplierId)
          throw new BusinessRuleError('Hợp đồng không thuộc nhà cung cấp này');
        if (contract.validTo < today())
          throw new BusinessRuleError('Hợp đồng đã hết hạn — không tạo được bảng giá');
        const season = found(await repo.findSeasonRange(trx, input.seasonId), 'mùa', input.seasonId);
        if (contract.validFrom > season.endDate || contract.validTo < season.startDate)
          throw new BusinessRuleError('Hợp đồng và mùa không có khoảng hiệu lực giao nhau.');

        // Phụ lục offer: bảng giá gắn vào phụ lục của chính HĐ nguyên tắc, không tạo HĐ mới (BE-PRC-29).
        const addendumId = input.addendumId ?? null;
        if (addendumId !== null) {
          const addendum = found(
            await repo.findAddendumOfContract(trx, addendumId, input.contractId),
            'phụ lục',
            addendumId,
          );
          const kind = await repo.findContractKindByCode(trx, addendum.kind);
          if (!kind?.isAddendum)
            throw new BusinessRuleError(`Phụ lục ${addendum.addendumNumber} không phải loại phụ lục`);
        }

        const existing = await repo.findActiveSheetForScope(
          trx,
          input.contractId,
          addendumId,
          input.seasonId,
        );
        if (existing)
          throw new ConflictError(
            addendumId === null
              ? 'Đã có bảng giá cho hợp đồng và mùa này'
              : 'Đã có bảng giá cho phụ lục và mùa này',
          );

        const supplier = found(
          await repo.findSupplierCategory(trx, input.supplierId),
          'nhà cung cấp',
          input.supplierId,
        );
        const serviceType = serviceTypeOfCategory(supplier.serviceCategory);
        const currencyCode = serviceType === 'restaurant' || serviceType === 'visa' ? 'USD' : 'VND';

        const sheet = await repo.insertPriceSheet(trx, {
          supplierId: input.supplierId,
          priceContractId: input.contractId,
          contractAddendumId: addendumId,
          seasonId: input.seasonId,
          serviceType,
          currencyCode,
          version: 1,
          status: 'DRAFT',
          createdBy: actorId,
          documentUrl: input.documentUrl ?? null,
        });
        if (input.contractDocumentUrl !== undefined) {
          await repo.updateContractDocument(trx, input.contractId, input.contractDocumentUrl);
          await supplierDocJobs.contract(trx, input.contractId);
        }
        await repo.insertHistory(trx, { priceSheetId: sheet.id, action: 'created', actorId });
        return sheet;
      }),

    /** Gắn/bỏ file bảng giá NCC gửi về — chỉ khi bảng còn sửa được. */
    updateSheet: (actorId: number, id: number, body: UpdatePriceSheetBody) =>
      runInTx(actorId, async (trx) => {
        const sheet = found(await repo.findPriceSheet(trx, id), 'bảng giá', id);
        if (!EDITABLE_STATUSES.includes(sheet.status)) throw new ConflictError('Bảng giá đang khoá');
        const { contractDocumentUrl, ...sheetBody } = body;
        if (contractDocumentUrl !== undefined) {
          await repo.updateContractDocument(trx, sheet.priceContractId, contractDocumentUrl);
          await supplierDocJobs.contract(trx, sheet.priceContractId);
        }
        // Bảng chưa duyệt chưa vào kho: worker tự bỏ qua; đã duyệt thì nhúng file mới.
        if (sheetBody.documentUrl !== undefined) await supplierDocJobs.priceSheet(trx, id);
        return found(
          await repo.updatePriceSheet(trx, id, { ...sheetBody, updatedAt: new Date() }),
          'bảng giá',
          id,
        );
      }),

    saveCells: (actorId: number, id: number, body: SaveCellsBody) =>
      runInTx(actorId, async (trx) => {
        const sheet = found(await repo.findPriceSheet(trx, id), 'bảng giá', id);
        if (!EDITABLE_STATUSES.includes(sheet.status)) throw new ConflictError('Bảng giá đang khoá');

        // Sao chép giá chỉ được lấy nguồn trong cùng nhà cung cấp (FE chỉ liệt kê nguồn cùng NCC,
        // nhưng client có thể gửi sheetId bất kỳ nên BE phải tự chặn).
        if (body.meta?.sourceSheetId != null) {
          const source = found(
            await repo.findPriceSheet(trx, body.meta.sourceSheetId),
            'bảng giá nguồn',
            body.meta.sourceSheetId,
          );
          if (source.supplierId !== sheet.supplierId)
            throw new BusinessRuleError('Chỉ sao chép được bảng giá của cùng nhà cung cấp');
          if (source.id === sheet.id) throw new BusinessRuleError('Không sao chép từ chính bảng giá này');
        }

        if (sheet.serviceType === 'attraction') await validateTicketPatches(trx, sheet, body.patches, repo);
        if (sheet.serviceType === 'restaurant')
          await validateRestaurantPatches(trx, sheet, body.patches, repo);
        const patches =
          sheet.serviceType === 'vehicle'
            ? await fillVehicleTypes(trx, sheet, body.patches, repo)
            : body.patches;
        for (const patch of patches) {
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

    /**
     * Gửi bảng giá. `direct` = người gửi có quyền price_sheet.submit_direct: duyệt luôn, hiệu lực lấy trọn
     * giao HĐ x mùa. Không có quyền → PENDING, chờ Quản lý bộ phận duyệt ở hàng đợi.
     */
    submit: (actorId: number, id: number, direct = false) =>
      runInTx(actorId, async (trx) => {
        const sheet = found(await repo.findPriceSheet(trx, id), 'bảng giá', id);
        if (!EDITABLE_STATUSES.includes(sheet.status)) throw new ConflictError('Bảng giá đang khoá');

        const contract = found(
          await repo.findContractRange(trx, sheet.priceContractId),
          'hợp đồng',
          sheet.priceContractId,
        );
        if (contract.validTo < today())
          throw new BusinessRuleError('Hợp đồng đã hết hạn — chưa gửi duyệt được');
        // HĐ đang đàm phán: giá chưa chốt nên bảng giá chỉ được lưu nháp.
        if (contract.negotiating)
          throw new BusinessRuleError('Hợp đồng đang đàm phán — bảng giá chỉ lưu nháp');

        // Ô của mục đã ngừng bán không phải đủ giá và không thuộc danh sách mục để kiểm tra.
        const activeCells = async () => {
          const [items, cells] = await Promise.all([
            repo.listServiceItems(trx, sheet.serviceType as never, sheet.supplierId),
            repo.listCells(trx, id),
          ]);
          const active = new Set(items.map((i) => i.id));
          return cells.filter((c) => active.has(Number(c.serviceItemId)));
        };
        if (sheet.serviceType === 'attraction') {
          const cells = await activeCells();
          await validateTicketPatches(
            trx,
            sheet,
            cells.map((c) => ({ ...c, serviceItemId: c.ticketTypeId ?? 0 })),
            repo,
            true,
          );
        }
        if (sheet.serviceType === 'restaurant') {
          const cells = await activeCells();
          await validateRestaurantPatches(
            trx,
            sheet,
            cells.map((c) => ({ ...c, serviceItemId: c.menuPackageId ?? 0 })),
            repo,
            true,
          );
        }

        const progress = await progressOf(trx, sheet);
        if (progress.total === 0) throw new BusinessRuleError('Chưa có mục dịch vụ nào');
        const left = progress.total - progress.filled;
        if (left > 0) throw new BusinessRuleError(`Còn ${left} ô chưa có giá`);

        const resubmit = sheet.status === 'RETURNED';
        await repo.updatePriceSheet(trx, id, {
          status: 'PENDING',
          submittedBy: actorId,
          submittedAt: new Date(),
        });
        await repo.insertHistory(trx, {
          priceSheetId: id,
          action: resubmit ? 'resubmitted' : 'submitted',
          actorId,
          cellCount: progress.filled,
        });

        if (!direct) return found(await repo.findPriceSheet(trx, id), 'bảng giá', id);

        const season = found(await repo.findSeasonRange(trx, sheet.seasonId), 'mùa', sheet.seasonId);
        const { from, to } = effectiveRange(contract, season);
        if (from > to) throw new BusinessRuleError('Hợp đồng và mùa không có khoảng hiệu lực giao nhau');
        const approved = await applyApproval(
          trx,
          {
            sheet,
            actorId,
            effectiveFrom: from,
            effectiveTo: to,
            note: 'Gửi thẳng — không qua hàng đợi duyệt',
          },
          { priceSheets: repo, approvals: approvalsRepo },
        );
        return found(approved, 'bảng giá', id);
      }),

    createNewVersion: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        const source = found(await repo.findPriceSheet(trx, id), 'bảng giá', id);
        if (source.status !== 'APPROVED')
          throw new BusinessRuleError('Chỉ tạo phiên bản mới từ bảng giá đã duyệt');

        const sheet = await repo.insertPriceSheet(trx, {
          supplierId: source.supplierId,
          priceContractId: source.priceContractId,
          // Version mới vẫn thuộc đúng phụ lục offer của bản cũ.
          contractAddendumId: source.contractAddendumId,
          seasonId: source.seasonId,
          serviceType: source.serviceType,
          currencyCode: source.currencyCode,
          // Phiên bản mới nhập lại giá trên cùng file NCC gửi về, nên kế thừa file của bản cũ.
          documentUrl: source.documentUrl,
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

    /**
     * Các đợt offer (phụ lục) của cùng một HĐ nguyên tắc — dùng để so sánh giá giữa các version
     * phụ lục mà không phải mở từng HĐ riêng.
     */
    listAddendumSheets: async (contractId: number) => {
      found(await repo.findContractRange(db, contractId), 'hợp đồng', contractId);
      return repo.listAddendumSheets(db, contractId);
    },

    listCopySources: async (id: number) => {
      const sheet = found(await repo.findPriceSheet(db, id), 'bảng giá', id);
      return repo.listCopySources(db, sheet.supplierId, id);
    },

    history: (id: number) => repo.listHistory(db, id),
  };
}

export type PriceSheetsService = ReturnType<typeof createPriceSheetsService>;
