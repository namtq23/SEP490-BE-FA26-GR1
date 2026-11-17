import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { NotFoundError } from '../../shared/errors/index.js';
import type { ToursRepository } from './tours.repository.js';
import type { QuotationDraftsRepository } from './quotation-drafts.repository.js';
import type { DraftBody } from './quotation-drafts.schemas.js';

/**
 * Nháp form "Tạo báo giá cho đoàn" lưu trên server (không mất khi đăng xuất / đổi máy).
 * Chỉ chính người tạo đọc và sửa nháp; tour phải còn nhìn thấy được với người đó.
 */
export function createQuotationDraftsService({
  db,
  runInTx,
  tours,
  repo,
}: {
  db: Executor;
  runInTx: TxRunner;
  tours: Pick<ToursRepository, 'find'>;
  repo: QuotationDraftsRepository;
}) {
  async function visibleTour(executor: Executor, actorId: number, tourId: number) {
    if (!(await tours.find(executor, tourId, actorId))) throw new NotFoundError('tour mẫu', tourId);
  }
  return {
    list: (actorId: number) => repo.list(db, actorId),
    async get(actorId: number, tourId: number) {
      await visibleTour(db, actorId, tourId);
      return (await repo.find(db, actorId, tourId)) ?? null;
    },
    save: (actorId: number, tourId: number, { payload }: DraftBody) =>
      runInTx(actorId, async (trx) => {
        await visibleTour(trx, actorId, tourId);
        await repo.upsert(trx, actorId, tourId, payload);
        return (await repo.find(trx, actorId, tourId))!;
      }),
    remove: (actorId: number, tourId: number) =>
      runInTx(actorId, async (trx) => {
        await repo.remove(trx, actorId, tourId);
      }),
  };
}
