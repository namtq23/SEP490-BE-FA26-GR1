import type { Kysely } from 'kysely';
import type { DB } from '../../../db/database.js';
import type { TxRunner } from '../../../db/transaction.js';
import { BusinessRuleError, NotFoundError } from '../../../shared/errors/index.js';
import { marketAffinityRepository as repo } from './market-affinity.repository.js';
import type { MarketAffinityBody } from './market-affinity.schemas.js';

/** BE-AIT-12 (§7.6, Q5): Quản lý cấu hình "thị trường gần nhau". */
export function createMarketAffinityService(deps: { db: Kysely<DB>; runInTx: TxRunner }) {
  return {
    list: () => repo.list(deps.db),
    async save(actorId: number, body: MarketAffinityBody) {
      if (body.marketAId === body.marketBId)
        throw new BusinessRuleError('Hai thị trường của một cặp phải khác nhau.');
      if (!(await repo.marketsExist(deps.db, [body.marketAId, body.marketBId])))
        throw new NotFoundError('phân khúc thị trường');
      const [marketAId, marketBId] = [body.marketAId, body.marketBId].sort((a, b) => a - b) as [
        number,
        number,
      ];
      await deps.runInTx(actorId, (trx) =>
        repo.upsert(trx, { marketAId, marketBId, weight: body.weight, actorId }),
      );
      return repo.list(deps.db);
    },
    async remove(actorId: number, id: number) {
      const removed = await deps.runInTx(actorId, (trx) => repo.remove(trx, id));
      if (!removed) throw new NotFoundError('cặp thị trường', id);
    },
  };
}
