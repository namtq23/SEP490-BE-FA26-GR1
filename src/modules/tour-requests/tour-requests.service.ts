import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { toPage } from '../../shared/http/pagination.js';
import type { TourRequestsRepository } from './tour-requests.repository.js';
import type { TourRequestInput, TourRequestQuery, TourRequestUpdate } from './tour-requests.schemas.js';

export function createTourRequestsService({
  db,
  runInTx,
  repo,
}: {
  db: Executor;
  runInTx: TxRunner;
  repo: TourRequestsRepository;
}) {
  async function get(id: number, executor = db) {
    const request = await repo.get(executor, id);
    if (!request) throw new NotFoundError('yêu cầu tour', id);
    return request;
  }
  async function unique(executor: Executor, code: string, except?: number) {
    const owner = await repo.codeOwner(executor, code);
    if (owner && owner.id !== except)
      throw new ConflictError('Mã yêu cầu đã tồn tại.', [
        { path: 'requestCode', message: 'Mã yêu cầu đã tồn tại.' },
      ]);
  }
  async function partnerExists(executor: Executor, id: number) {
    if (!(await repo.partner(executor, id)))
      throw new BusinessRuleError('Đối tác không tồn tại.');
  }
  return {
    get,
    async list(query: TourRequestQuery) {
      const { rows, total } = await repo.list(db, query);
      return toPage(rows, total, query);
    },
    create: (actorId: number, input: TourRequestInput) =>
      runInTx(actorId, async (trx) => {
        await partnerExists(trx, input.partnerAgentId);
        await unique(trx, input.requestCode);
        const { id } = await repo.create(trx, input);
        return get(id, trx);
      }),
    update: (actorId: number, id: number, input: TourRequestUpdate) =>
      runInTx(actorId, async (trx) => {
        if (!(await repo.lock(trx, id))) throw new NotFoundError('yêu cầu tour', id);
        if (input.partnerAgentId !== undefined) await partnerExists(trx, input.partnerAgentId);
        if (input.requestCode !== undefined) await unique(trx, input.requestCode, id);
        await repo.update(trx, id, input);
        return get(id, trx);
      }),
    remove: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        if (!(await repo.lock(trx, id))) throw new NotFoundError('yêu cầu tour', id);
        // tour.tour_request_id là FK RESTRICT: đã lập tour thì không xoá được yêu cầu.
        const request = await get(id, trx);
        if (request.tourCount > 0)
          throw new BusinessRuleError(
            `Yêu cầu đã được lập ${request.tourCount} tour; không thể xoá để bảo toàn lịch sử.`,
          );
        await repo.remove(trx, id);
      }),
  };
}
export type TourRequestsService = ReturnType<typeof createTourRequestsService>;
