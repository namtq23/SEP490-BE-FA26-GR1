import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { toPage } from '../../shared/http/pagination.js';
import type { AddressSuggester } from './address-suggestions.js';
import type { CountriesRepository } from './countries.repository.js';
import type {
  AddressSuggestionQuery,
  CountryListQuery,
  CountryReferenceQuery,
  CreateCountryBody,
  UpdateCountryBody,
} from './countries.schemas.js';
import countries from './countries.json' with { type: 'json' };

export interface CountryReference {
  code: string;
  name: string;
  nameEn: string;
}

/** Danh sách quốc gia chuẩn ISO 3166-1 (tên tiếng Việt) — admin chọn từ đây, không gõ tay mã. */
const REFERENCE: CountryReference[] = countries;
const BY_CODE = new Map(REFERENCE.map((c) => [c.code, c]));

/** So khớp không dấu, không phân biệt hoa thường ("viet" → "Việt Nam"). */
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();
const matches = (c: CountryReference, q: string) =>
  [c.code, c.name, c.nameEn].some((v) => fold(v).includes(q));

export interface CountriesServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: CountriesRepository;
  suggestAddress: AddressSuggester;
}

export function createCountriesService({ db, runInTx, repo, suggestAddress }: CountriesServiceDeps) {
  return {
    /** Gợi ý địa chỉ chỉ trong khu vực đã chọn, hoặc mọi khu vực có trong danh mục (để tự điền khu vực). */
    async addressSuggestions({ q, countryId }: AddressSuggestionQuery) {
      const ids = await repo.listIdsByCode(db);
      let codes = [...ids.keys()];
      if (countryId !== undefined) {
        const country = await repo.findById(db, countryId);
        if (!country) throw new NotFoundError('khu vực', countryId);
        codes = [country.code];
      }
      const rows = await suggestAddress(q, codes);
      return rows.flatMap((r) => {
        const id = ids.get(r.countryCode);
        return id === undefined ? [] : [{ ...r, countryId: id }];
      });
    },

    async list(query: CountryListQuery) {
      // Tên tiếng Anh không lưu DB → tìm trong danh sách chuẩn rồi lọc theo mã.
      const q = query.search ? fold(query.search) : '';
      const codes = q ? REFERENCE.filter((c) => fold(c.nameEn).includes(q)).map((c) => c.code) : [];
      const { rows, total } = await repo.list(db, query, codes);
      return toPage(
        rows.map((r) => ({ ...r, nameEn: BY_CODE.get(r.code)?.nameEn ?? null })),
        total,
        query,
      );
    },

    async reference({ search, limit }: CountryReferenceQuery) {
      const added = new Set(await repo.listCodes(db));
      const q = fold(search ?? '');
      return REFERENCE.filter((c) => !q || matches(c, q))
        .slice(0, limit)
        .map((c) => ({ ...c, added: added.has(c.code) }));
    },

    create: (actorId: number, { code, name }: CreateCountryBody) =>
      runInTx(actorId, async (trx) => {
        const ref = BY_CODE.get(code);
        if (!ref) throw new BusinessRuleError(`Mã ${code} không có trong danh sách quốc gia chuẩn`);
        if (await repo.findByCode(trx, code))
          throw new ConflictError(`${ref.name} (${code}) đã có trong danh mục khu vực`, [
            { location: 'body', path: 'code', message: `${ref.name} (${code}) đã có trong danh mục` },
          ]);
        return {
          ...(await repo.insert(trx, { code, name: name ?? ref.name })),
          nameEn: ref.nameEn,
          supplierCount: 0,
        };
      }),

    update: (actorId: number, id: number, { name }: UpdateCountryBody) =>
      runInTx(actorId, async (trx) => {
        const row = await repo.update(trx, id, name);
        if (!row) throw new NotFoundError('khu vực', id);
        const { suppliers } = await repo.usage(trx, id);
        return { ...row, nameEn: BY_CODE.get(row.code)?.nameEn ?? null, supplierCount: suppliers };
      }),

    remove: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        const row = await repo.findById(trx, id);
        if (!row) throw new NotFoundError('khu vực', id);
        const { suppliers, areas, addresses } = await repo.usage(trx, id);
        if (suppliers + areas + addresses > 0)
          throw new ConflictError(
            `Không xoá được ${row.name}: đang dùng bởi ${suppliers} NCC, ${areas} tỉnh/thành, ${addresses} địa chỉ`,
          );
        await repo.remove(trx, id);
      }),
  };
}

export type CountriesService = ReturnType<typeof createCountriesService>;
