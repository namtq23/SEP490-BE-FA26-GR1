import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { ConflictError, NotFoundError, BusinessRuleError } from '../../shared/errors/index.js';
import { toPage } from '../../shared/http/pagination.js';
import { countryTerms } from './partner-country.js';
import type { PartnersRepository } from './partners.repository.js';
import type { PartnerInput, PartnerQuery, PartnerUpdate } from './partners.schemas.js';

export function createPartnersService({
  db,
  runInTx,
  repo,
}: {
  db: Executor;
  runInTx: TxRunner;
  repo: PartnersRepository;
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
  return {
    get,
    async list(query: PartnerQuery) {
      let terms: string[] | undefined;
      if (query.marketSegmentId) {
        const segment = await repo.segmentCountries(db, query.marketSegmentId);
        terms = segment ? countryTerms(segment.codes, segment.names) : [];
        // Phân khúc không tồn tại hoặc chưa gắn nước nào → không đối tác nào khớp.
        if (!terms.length) return toPage([], 0, query);
      }
      const { rows, total } = await repo.list(db, query, terms);
      return toPage(rows, total, query);
    },
    create: (actorId: number, input: PartnerInput) =>
      runInTx(actorId, async (trx) => {
        await unique(trx, input.code);
        const { id } = await repo.create(trx, input);
        return get(id, trx);
      }),
    update: (actorId: number, id: number, input: PartnerUpdate) =>
      runInTx(actorId, async (trx) => {
        if (!(await repo.lock(trx, id))) throw new NotFoundError('đối tác', id);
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
