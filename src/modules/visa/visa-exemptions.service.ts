import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
import { supplierDocJobs } from '../ai/sources/supplier-doc-jobs.js';
import type { VisaExemptionsRepository } from './visa-exemptions.repository.js';
import type {
  CreateVisaExemptionBody,
  UpdateVisaExemptionBody,
  VisaExemptionListQuery,
} from './visa-exemptions.schemas.js';

export interface VisaExemptionsDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: VisaExemptionsRepository;
}

/** Danh mục khu vực miễn visa theo quốc tịch + giấy tờ (vd sổ thông hành), chỉ để gợi ý khi lập báo giá. */
export function createVisaExemptionsService({ db, runInTx, repo }: VisaExemptionsDeps) {
  async function requireExemption(executor: Executor, id: number) {
    const row = await repo.find(executor, id);
    if (!row) throw new NotFoundError('khu vực miễn visa', id);
    return row;
  }

  return {
    list: (query: VisaExemptionListQuery) => repo.list(db, query),

    create: (actorId: number, input: CreateVisaExemptionBody) =>
      runInTx(actorId, async (trx) => {
        const area = await repo.findArea(trx, input.administrativeAreaId);
        if (!area)
          throw new BusinessRuleError(`Khu vực #${input.administrativeAreaId} không tồn tại`, {
            administrativeAreaId: input.administrativeAreaId,
          });
        if (input.nationalityCountryId != null && !(await repo.countryExists(trx, input.nationalityCountryId)))
          throw new BusinessRuleError(`Quốc tịch #${input.nationalityCountryId} không tồn tại`, {
            nationalityCountryId: input.nationalityCountryId,
          });
        const { id } = await repo.insert(trx, { ...input, countryId: area.countryId });
        await supplierDocJobs.visaCountry(trx, area.countryId);
        return requireExemption(trx, id);
      }),

    update: (actorId: number, id: number, input: UpdateVisaExemptionBody) =>
      runInTx(actorId, async (trx) => {
        const current = await requireExemption(trx, id);
        await repo.update(trx, id, input);
        await supplierDocJobs.visaCountry(trx, current.countryId);
        return requireExemption(trx, id);
      }),

    remove: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        const current = await requireExemption(trx, id);
        await repo.delete(trx, id);
        await supplierDocJobs.visaCountry(trx, current.countryId);
      }),

    /**
     * Lịch trình cần visa nếu có ít nhất một khu vực chưa được miễn cho quốc tịch này.
     * Chỉ là gợi ý: người lập báo giá vẫn tự quyết định có thêm dòng visa hay không.
     */
    async requirements(nationalityCountryId: number, areaIds: number[]) {
      const known = await repo.areasExist(db, areaIds);
      const unknown = areaIds.filter((id) => !known.includes(id));
      if (unknown.length)
        throw new BusinessRuleError('Có khu vực không tồn tại', { administrativeAreaIds: unknown });
      const exemptions = await repo.activeFor(db, nationalityCountryId, areaIds);
      const exempt = new Set(exemptions.map((e) => e.administrativeAreaId));
      const notExemptAreaIds = areaIds.filter((id) => !exempt.has(id));
      return { visaRequired: notExemptAreaIds.length > 0, notExemptAreaIds, exemptions };
    },
  };
}

export type VisaExemptionsService = ReturnType<typeof createVisaExemptionsService>;
