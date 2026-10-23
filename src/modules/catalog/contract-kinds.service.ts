import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
import type { ContractKindsRepository } from './contract-kinds.repository.js';
import type {
  ContractKindStatusBody,
  CreateContractKindBody,
  UpdateContractKindBody,
} from './contract-kinds.schemas.js';

export interface ContractKindsServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: ContractKindsRepository;
}

const found = <T>(row: T | undefined, id: number): T => {
  if (!row) throw new NotFoundError('loại hợp đồng', id);
  return row;
};

export function createContractKindsService(deps: ContractKindsServiceDeps) {
  const { db, runInTx, repo } = deps;

  /** Mức dùng theo mã loại = HĐ + phụ lục, để cả list và lúc xoá dùng chung một con số. */
  async function usageByCode(executor: Executor) {
    const [contracts, addenda] = await Promise.all([
      repo.countContractsByKind(executor),
      repo.countAddendaByKind(executor),
    ]);
    const used = new Map<string, number>();
    for (const r of [...contracts, ...addenda])
      used.set(r.kind, (used.get(r.kind) ?? 0) + Number(r.total));
    return used;
  }

  async function withUsage(executor: Executor, id?: number) {
    const [rows, used] = await Promise.all([repo.list(executor), usageByCode(executor)]);
    const mapped = rows.map((r) => ({ ...r, usageCount: used.get(r.code) ?? 0 }));
    return id === undefined ? mapped : found(mapped.find((r) => r.id === id), id);
  }

  return {
    list: () => withUsage(db),

    create: (actorId: number, input: CreateContractKindBody) =>
      runInTx(actorId, async (trx) => {
        if (await repo.findByCode(trx, input.code))
          throw new BusinessRuleError(`Mã loại ${input.code} đã có`);
        const sortOrder = ((await repo.maxSortOrder(trx))?.maxSort ?? 0) + 1;
        const row = await repo.insert(trx, { ...input, sortOrder });
        return { ...row, usageCount: 0 };
      }),

    update: (actorId: number, id: number, input: UpdateContractKindBody) =>
      runInTx(actorId, async (trx) => {
        const current = found(await repo.find(trx, id), id);
        // FK price_contract.kind → contract_kind(code) có ON UPDATE CASCADE nên HĐ cũ đi theo mã mới.
        if (input.code && input.code !== current.code && (await repo.findByCode(trx, input.code)))
          throw new BusinessRuleError(`Mã loại ${input.code} đã có`);
        found(await repo.update(trx, id, input), id);
        return withUsage(trx, id);
      }),

    /** Khoá loại thay cho xoá khi đã có HĐ dùng: HĐ cũ giữ nguyên loại, form mới không chọn được nữa. */
    setStatus: (actorId: number, id: number, input: ContractKindStatusBody) =>
      runInTx(actorId, async (trx) => {
        found(await repo.find(trx, id), id);
        found(await repo.update(trx, id, { disabled: input.disabled }), id);
        return withUsage(trx, id);
      }),

    remove: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        const kind = found(await repo.find(trx, id), id);
        const total = (await usageByCode(trx)).get(kind.code) ?? 0;
        if (total > 0)
          throw new BusinessRuleError(
            `Không xoá được: loại hợp đồng đang dùng ở ${total} hợp đồng/phụ lục — hãy khoá loại này`,
          );
        await repo.remove(trx, id);
      }),

    /** Dùng khi tạo/sửa HĐ & phụ lục: mã phải có trong danh mục, chưa khoá và đúng kiểu (HĐ / phụ lục). */
    assertUsable: async (executor: Executor, code: string, forAddendum: boolean) => {
      const kind = await repo.findByCode(executor, code);
      if (!kind) throw new BusinessRuleError(`Loại hợp đồng ${code} không có trong danh mục`);
      if (kind.disabled) throw new BusinessRuleError(`Loại hợp đồng ${kind.name} đã bị khoá`);
      if (forAddendum !== kind.isAddendum)
        throw new BusinessRuleError(
          forAddendum
            ? `${kind.name} là loại hợp đồng độc lập, không dùng cho phụ lục`
            : `${kind.name} chỉ dùng cho phụ lục, không tạo được hợp đồng riêng`,
        );
      return kind;
    },
  };
}

export type ContractKindsService = ReturnType<typeof createContractKindsService>;
