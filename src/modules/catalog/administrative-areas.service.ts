import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import type { AdministrativeAreasRepository } from './administrative-areas.repository.js';
import type { CreateAdministrativeAreaBody } from './administrative-areas.schemas.js';

export interface AdministrativeAreasDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: AdministrativeAreasRepository;
}

/** "Quảng Ninh" → "QUANG-NINH" (bỏ dấu, chữ hoa, ký tự lạ thành gạch ngang). */
export const areaCodeFromName = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'D')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);

/** Tỉnh/thành (khu vực hành chính) của từng quốc gia, dùng cho danh mục miễn visa. */
export function createAdministrativeAreasService({ db, runInTx, repo }: AdministrativeAreasDeps) {
  return {
    list: (countryId?: number) => repo.list(db, countryId),

    create: (actorId: number, input: CreateAdministrativeAreaBody) =>
      runInTx(actorId, async (trx) => {
        if (!(await repo.countryExists(trx, input.countryId)))
          throw new BusinessRuleError(`Quốc gia #${input.countryId} không tồn tại`, {
            countryId: input.countryId,
          });
        const code = input.code ?? areaCodeFromName(input.name);
        if (!code) throw new BusinessRuleError('Không sinh được mã từ tên, hãy nhập mã khu vực');
        if (await repo.findByCode(trx, input.countryId, code))
          throw new ConflictError(`Mã khu vực ${code} đã có trong quốc gia này`, { code });
        const { id } = await repo.insert(trx, {
          countryId: input.countryId,
          code,
          name: input.name,
          areaType: input.areaType,
        });
        const row = await repo.find(trx, id);
        if (!row) throw new NotFoundError('khu vực', id);
        return row;
      }),

    remove: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        if (!(await repo.find(trx, id))) throw new NotFoundError('khu vực', id);
        const usage = await repo.usage(trx, id);
        if (Object.values(usage).some((v) => v > 0))
          throw new ConflictError('Khu vực đang được dùng (miễn visa, địa chỉ hoặc khu vực con), không xoá được', usage);
        await repo.remove(trx, id);
      }),
  };
}

export type AdministrativeAreasService = ReturnType<typeof createAdministrativeAreasService>;
