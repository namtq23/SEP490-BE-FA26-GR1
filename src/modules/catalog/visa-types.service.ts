import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { ConflictError, NotFoundError } from '../../shared/errors/index.js';
import type { VisaTypesRepository } from './visa-types.repository.js';
import type { CreateVisaTypeBody, UpdateVisaTypeBody } from './visa-types.schemas.js';

export interface VisaTypesServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: VisaTypesRepository;
}

/** Danh mục loại visa (BE-CAT-41…44). */
export function createVisaTypesService({ db, runInTx, repo }: VisaTypesServiceDeps) {
  const withCount = <T extends { usageCount: unknown }>(row: T) => ({
    ...row,
    usageCount: Number(row.usageCount),
  });

  async function item(executor: Executor, id: number) {
    const row = (await repo.list(executor)).find((r) => r.id === id);
    if (!row) throw new NotFoundError('loại visa', id);
    return withCount(row);
  }

  async function assertCodeFree(executor: Executor, code: string, exceptId?: number) {
    const dup = await repo.findByCode(executor, code);
    if (dup && dup.id !== exceptId) throw new ConflictError(`Mã loại visa ${code} đã có`, { code });
  }

  return {
    list: async () => (await repo.list(db)).map(withCount),

    create: (actorId: number, input: CreateVisaTypeBody) =>
      runInTx(actorId, async (trx) => {
        await assertCodeFree(trx, input.code);
        const { id } = await repo.insert(trx, input);
        return item(trx, id);
      }),

    update: (actorId: number, id: number, input: UpdateVisaTypeBody) =>
      runInTx(actorId, async (trx) => {
        if (!(await repo.find(trx, id))) throw new NotFoundError('loại visa', id);
        if (input.code) await assertCodeFree(trx, input.code, id);
        await repo.update(trx, id, input);
        return item(trx, id);
      }),

    /** Chỉ xoá loại chưa có dịch vụ visa (FK ON DELETE RESTRICT), báo 409 rõ ràng thay vì lỗi FK. */
    remove: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        if (!(await repo.find(trx, id))) throw new NotFoundError('loại visa', id);
        const usageCount = await repo.usageCount(trx, id);
        if (usageCount > 0)
          throw new ConflictError('Loại visa đang được dịch vụ visa sử dụng, không xoá được', {
            visaServiceCount: usageCount,
          });
        await repo.remove(trx, id);
      }),
  };
}

export type VisaTypesService = ReturnType<typeof createVisaTypesService>;
