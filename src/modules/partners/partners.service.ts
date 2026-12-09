import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { ConflictError, NotFoundError, BusinessRuleError } from '../../shared/errors/index.js';
import { toPage } from '../../shared/http/pagination.js';
import { canSeePartner, ownerFilter, seesOwnPartnersOnly, type PartnerViewer } from './partner-access.js';
import type { PartnerOwnerRepository } from './partner-owner.repository.js';
import type { PartnersRepository } from './partners.repository.js';
import type { PartnerInput, PartnerQuery, PartnerUpdate } from './partners.schemas.js';

export function createPartnersService({
  db,
  runInTx,
  repo,
  owners,
}: {
  db: Executor;
  runInTx: TxRunner;
  repo: PartnersRepository;
  /** Ghi lịch sử khi sale tự tạo mã khách (tự phụ trách). */
  owners: Pick<PartnerOwnerRepository, 'logHistory'>;
}) {
  async function get(id: number, executor = db) {
    const partner = await repo.get(executor, id);
    if (!partner) throw new NotFoundError('đối tác', id);
    return partner;
  }
  async function unique(executor: Executor, code: string, except?: number) {
    const owner = await repo.codeOwner(executor, code);
    if (owner && owner.id !== except)
      throw new ConflictError('Mã đối tác đã tồn tại.', [
        { path: 'code', message: 'Mã đối tác đã tồn tại.' },
      ]);
  }
  /** Sale chỉ thấy mã mình phụ trách: mã của người khác coi như không tồn tại (404). */
  async function getFor(viewer: PartnerViewer, id: number, executor = db) {
    const partner = await get(id, executor);
    if (!canSeePartner(viewer, partner.owner?.id ?? null)) throw new NotFoundError('đối tác', id);
    return partner;
  }
  return {
    get,
    getFor,
    async list(query: PartnerQuery, viewer: PartnerViewer) {
      const { rows, total } = await repo.list(db, query, ownerFilter(viewer, query.owner));
      return toPage(rows, total, query);
    },
    /** Sale tạo mã khách mới → tự phụ trách (Trưởng BP Thị trường chuyển lại được). Quản trị tạo → chưa phân công. */
    create: (viewer: PartnerViewer, input: PartnerInput) =>
      runInTx(viewer.id, async (trx) => {
        await unique(trx, input.code);
        const ownerUserId = seesOwnPartnersOnly(viewer) ? viewer.id : null;
        const { id } = await repo.create(trx, { ...input, ownerUserId });
        if (ownerUserId)
          await owners.logHistory(trx, [
            { partnerAgentId: id, fromUserId: null, toUserId: ownerUserId, reason: null, actorId: viewer.id },
          ]);
        return get(id, trx);
      }),
    update: (viewer: PartnerViewer, id: number, input: PartnerUpdate) =>
      runInTx(viewer.id, async (trx) => {
        if (!(await repo.lock(trx, id))) throw new NotFoundError('đối tác', id);
        await getFor(viewer, id, trx);
        if (input.code !== undefined) await unique(trx, input.code, id);
        await repo.update(trx, id, input);
        return get(id, trx);
      }),
    remove: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        if (!(await repo.lock(trx, id))) throw new NotFoundError('đối tác', id);
        const partner = await get(id, trx);
        if (partner.quotationCount || partner.requestCount || partner.restrictionCount)
          throw new BusinessRuleError('Đối tác đã được sử dụng; không thể xoá để bảo toàn lịch sử.');
        await repo.remove(trx, id);
      }),
  };
}
export type PartnersService = ReturnType<typeof createPartnersService>;
