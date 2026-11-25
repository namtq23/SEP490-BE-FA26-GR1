import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError } from '../../shared/errors/index.js';
import { assertQuotationOwner } from './quotation-access.js';
import type { QuotationCollaboratorsRepository } from './quotation-collaborators.repository.js';
import { requireQuotation, type QuotationRepos } from './quotation-detail.js';

export interface QuotationCollaboratorsServiceDeps extends QuotationRepos {
  db: Executor;
  runInTx: TxRunner;
  collaborators: QuotationCollaboratorsRepository;
}

/** Người tạo cấp quyền cùng sửa báo giá cho seller khác (theo mã báo giá, không gồm đoàn). */
export function createQuotationCollaboratorsService(deps: QuotationCollaboratorsServiceDeps) {
  const { db, runInTx, collaborators } = deps;
  const repos: QuotationRepos = { quotations: deps.quotations, items: deps.items };

  return {
    async list(id: number) {
      const q = await requireQuotation(db, repos, id);
      return collaborators.list(db, q.quotationNumber);
    },

    /** Người có quyền quotation.manage, trừ chính người gọi (người tạo không tự cấp cho mình). */
    async candidates(actorId: number) {
      return (await collaborators.candidates(db)).filter((u) => u.userId !== actorId);
    },

    set: (actorId: number, id: number, userIds: number[]) =>
      runInTx(actorId, async (trx) => {
        const q = await requireQuotation(trx, repos, id);
        assertQuotationOwner(q, actorId, 'Chỉ người tạo được cấp hoặc thu hồi quyền cùng sửa báo giá này.');
        const wanted = [...new Set(userIds)].filter((u) => u !== q.createdBy);
        const allowed = new Set((await collaborators.candidates(trx)).map((u) => u.userId));
        const invalid = wanted.filter((u) => !allowed.has(u));
        if (invalid.length)
          throw new BusinessRuleError('Chỉ cấp quyền cho tài khoản đang hoạt động có quyền quản lý báo giá.', {
            invalidUserIds: invalid,
          });
        await collaborators.replace(trx, q.quotationNumber, wanted, actorId);
        return collaborators.list(trx, q.quotationNumber);
      }),
  };
}

export type QuotationCollaboratorsService = ReturnType<typeof createQuotationCollaboratorsService>;
