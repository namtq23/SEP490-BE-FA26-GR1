import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError } from '../../shared/errors/index.js';
import { assertQuotationManager } from './quotation-access.js';
import type { QuotationCollaboratorsRepository } from './quotation-collaborators.repository.js';
import { requireQuotation, type QuotationRepos } from './quotation-detail.js';

export interface QuotationCollaboratorsServiceDeps extends QuotationRepos {
  db: Executor;
  runInTx: TxRunner;
  collaborators: QuotationCollaboratorsRepository;
}

/**
 * Người cùng sửa báo giá (issue #110). ĐÃ BỎ chia sẻ giữa các sale (specs/truong-bp-sale, 29/11/2026): sale không
 * thấy báo giá của nhau; muốn người khác làm thì Trưởng BP Thị trường chuyển mã khách. Chỉ còn đọc danh sách cũ và
 * thu hồi hết (gửi danh sách rỗng); cấp mới → 422.
 */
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
        await assertQuotationManager(trx, q, actorId);
        if (userIds.length)
          throw new BusinessRuleError(
            'Đã bỏ chia sẻ báo giá giữa các sale. Muốn sale khác làm thì nhờ Trưởng BP Thị trường chuyển mã khách.',
          );
        const wanted: number[] = [];
        await collaborators.replace(trx, q.quotationNumber, wanted, actorId);
        return collaborators.list(trx, q.quotationNumber);
      }),
  };
}

export type QuotationCollaboratorsService = ReturnType<typeof createQuotationCollaboratorsService>;
