import { randomUUID } from 'node:crypto';
import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { toPage } from '../../shared/http/pagination.js';
import {
  assertCanQuoteFor as defaultAssertCanQuoteFor,
  canSeePartner,
  ownerFilter,
  type AssertCanQuoteFor,
  type PartnerViewer,
} from '../partners/partner-access.js';
import type { TourRequestsRepository } from './tour-requests.repository.js';
import type { TourRequestInput, TourRequestQuery, TourRequestUpdate } from './tour-requests.schemas.js';

export function createTourRequestsService({
  db,
  runInTx,
  repo,
  assertCanQuoteFor = defaultAssertCanQuoteFor,
}: {
  db: Executor;
  runInTx: TxRunner;
  repo: TourRequestsRepository;
  /** Chỉ sale phụ trách mã khách được tạo / chuyển yêu cầu tour sang mã đó (specs/truong-bp-sale §5). */
  assertCanQuoteFor?: AssertCanQuoteFor;
}) {
  async function get(id: number, executor = db) {
    const request = await repo.get(executor, id);
    if (!request) throw new NotFoundError('yêu cầu tour', id);
    return request;
  }
  /** Sale chỉ thấy yêu cầu của mã khách mình phụ trách: của người khác → 404. */
  async function getFor(viewer: PartnerViewer, id: number, executor = db) {
    const request = await get(id, executor);
    if (!canSeePartner(viewer, request.partnerOwnerUserId)) throw new NotFoundError('yêu cầu tour', id);
    return request;
  }
  async function unique(executor: Executor, code: string, except?: number) {
    const owner = await repo.codeOwner(executor, code);
    if (owner && owner.id !== except)
      throw new ConflictError('Mã yêu cầu đã tồn tại.', [
        { path: 'requestCode', message: 'Mã yêu cầu đã tồn tại.' },
      ]);
  }
  /** `YC-00042`; nếu mã đó đã bị nhập tay trước đây thì thêm hậu tố `-2`, `-3`… */
  async function autoCode(executor: Executor, id: number) {
    const base = `YC-${String(id).padStart(5, '0')}`;
    for (let n = 1; ; n++) {
      const code = n === 1 ? base : `${base}-${n}`;
      if (!(await repo.codeOwner(executor, code))) return code;
    }
  }
  async function partnerExists(executor: Executor, id: number) {
    if (!(await repo.partner(executor, id))) throw new BusinessRuleError('Đối tác không tồn tại.');
  }
  /** Tỉnh/thành, hạng sao, phân khúc phải có trong danh mục (BE-AIR-03). */
  async function catalogRefs(executor: Executor, input: TourRequestUpdate) {
    if (input.areaIds?.length) {
      const found = new Set(await repo.existingAreaIds(executor, input.areaIds));
      const missing = [...new Set(input.areaIds)].filter((a) => !found.has(a));
      if (missing.length)
        throw new BusinessRuleError(`Tỉnh/thành không tồn tại: ${missing.join(', ')}.`, [
          { path: 'areaIds', message: 'Tỉnh/thành không tồn tại.' },
        ]);
    }
    if (input.starTierId && !(await repo.starTier(executor, input.starTierId)))
      throw new BusinessRuleError('Hạng sao không tồn tại.');
    if (input.marketSegmentId && !(await repo.marketSegment(executor, input.marketSegmentId)))
      throw new BusinessRuleError('Phân khúc thị trường không tồn tại.');
  }
  return {
    get,
    getFor,
    async list(query: TourRequestQuery, viewer: PartnerViewer) {
      const { rows, total } = await repo.list(db, query, ownerFilter(viewer));
      return toPage(rows, total, query);
    },
    create: (actorId: number, input: TourRequestInput) =>
      runInTx(actorId, async (trx) => {
        await partnerExists(trx, input.partnerAgentId);
        await assertCanQuoteFor(trx, input.partnerAgentId, actorId);
        if (input.requestCode) await unique(trx, input.requestCode);
        await catalogRefs(trx, input);
        // Không nhập mã → giữ chỗ bằng mã tạm rồi đặt mã theo id (không trùng, không tranh chấp số thứ tự).
        const { id } = await repo.create(trx, {
          ...input,
          requestCode: input.requestCode ?? `TMP-${randomUUID()}`,
        });
        if (!input.requestCode) await repo.setCode(trx, id, await autoCode(trx, id));
        if (input.areaIds) await repo.replaceAreas(trx, id, input.areaIds);
        return get(id, trx);
      }),
    update: (viewer: PartnerViewer, id: number, input: TourRequestUpdate) =>
      runInTx(viewer.id, async (trx) => {
        if (!(await repo.lock(trx, id))) throw new NotFoundError('yêu cầu tour', id);
        const current = await getFor(viewer, id, trx);
        if (input.partnerAgentId !== undefined && input.partnerAgentId !== current.partnerAgentId) {
          await partnerExists(trx, input.partnerAgentId);
          await assertCanQuoteFor(trx, input.partnerAgentId, viewer.id);
        }
        if (input.requestCode !== undefined) await unique(trx, input.requestCode, id);
        await catalogRefs(trx, input);
        await repo.update(trx, id, input);
        if (input.areaIds) await repo.replaceAreas(trx, id, input.areaIds);
        return get(id, trx);
      }),
    remove: (viewer: PartnerViewer, id: number) =>
      runInTx(viewer.id, async (trx) => {
        if (!(await repo.lock(trx, id))) throw new NotFoundError('yêu cầu tour', id);
        // tour.tour_request_id là FK RESTRICT: đã lập tour thì không xoá được yêu cầu.
        const request = await getFor(viewer, id, trx);
        if (request.tourCount > 0)
          throw new BusinessRuleError(
            `Yêu cầu đã được lập ${request.tourCount} tour; không thể xoá để bảo toàn lịch sử.`,
          );
        await repo.remove(trx, id);
      }),
  };
}
export type TourRequestsService = ReturnType<typeof createTourRequestsService>;
