import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import type { AuthUser } from '../../shared/auth-user.js';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError } from '../../shared/errors/index.js';
import { Permission } from '../../shared/permissions.js';
import { pricesRepository } from '../prices/prices.repository.js';
import { repositoryCategories } from '../prices/repository-scope.js';
import { guestsRepository as repo, type GuestRow } from './guests.repository.js';
import type { GuestDto, GuestInput, GuestListDto } from './guests.schemas.js';

export interface GuestsServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  /** Ngày hôm nay (YYYY-MM-DD), tách ra để test. */
  today?: () => string;
}

type Quotation = NonNullable<Awaited<ReturnType<typeof repo.findQuotation>>>;

/**
 * Nhân viên visa = có quyền quản lý NCC/dịch vụ VÀ thuộc bộ phận phụ trách VISA (Xe–Visa: Nhân viên giá, Quản lý).
 * Nhân viên Lưu trú / Nhà hàng cũng có supplier.manage nhưng không phải nhân viên visa. Cùng cách xác định
 * bộ phận với Kho giá (repositoryCategories).
 */
async function isVisaStaff(executor: Executor, user: AuthUser): Promise<boolean> {
  if (!user.permissions.has(Permission.SupplierManage)) return false;
  const categories = repositoryCategories(await pricesRepository.repositoryAccess(executor, user.id));
  return categories !== null && categories.includes('VISA');
}
const isOwner = (user: AuthUser, q: Quotation) => q.createdBy === user.id;
/** Báo giá đang trong vòng vận hành (UC-D01) và chưa "Hoàn tất" thì mới sửa đoàn/visa. */
const isOpen = (q: Quotation) => q.status === 'CONFIRMED' && !!q.fulfilmentStage && q.fulfilmentStage !== 'DONE';

const mask = (passport: string) => `••••${passport.slice(-4)}`;

const addMonths = (iso: string, months: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
};

/** Nhiều nước yêu cầu hộ chiếu còn hạn ≥ 6 tháng tính từ ngày nhập cảnh; hết hạn trước ngày về thì chắc chắn lỗi. */
export function passportWarning(expiresOn: string | null, startDate: string, endDate: string): string | null {
  if (!expiresOn) return null;
  if (expiresOn < endDate) return 'Hộ chiếu hết hạn trước ngày kết thúc tour';
  if (expiresOn < addMonths(startDate, 6)) return 'Hộ chiếu còn hạn dưới 6 tháng tính từ ngày đi';
  return null;
}

const toRow = (g: GuestInput): GuestRow => ({
  fullName: g.fullName,
  gender: g.gender,
  dateOfBirth: g.dateOfBirth,
  nationalityCountryId: g.nationalityCountryId,
  passportNumber: g.passportNumber,
  passportIssuedOn: g.passportIssuedOn,
  passportExpiresOn: g.passportExpiresOn,
  visaTypeId: g.visaTypeId,
  specialRequests: g.specialRequests,
  specialNote: g.specialNote,
});

/** Số hộ chiếu trùng trong chính danh sách gửi lên hoặc với khách đã có. */
function duplicatePassports(guests: GuestInput[], existing: Set<string>): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const g of guests) {
    if (!g.passportNumber) continue;
    const key = g.passportNumber.toUpperCase();
    if (existing.has(key) || seen.has(key)) dup.add(g.passportNumber);
    seen.add(key);
  }
  return [...dup];
}

export function createGuestsService({ db, runInTx, today = () => new Date().toISOString().slice(0, 10) }: GuestsServiceDeps) {
  async function load(executor: Executor, quotationId: number) {
    const q = await repo.findQuotation(executor, quotationId);
    if (!q) throw new NotFoundError('báo giá', quotationId);
    return q;
  }

  /** Sale phụ trách sửa danh sách đoàn (UC-D02). */
  async function loadForRoster(executor: Executor, user: AuthUser, quotationId: number) {
    const q = await load(executor, quotationId);
    if (!isOwner(user, q)) throw new ForbiddenError('Chỉ Sale phụ trách báo giá được sửa danh sách đoàn.');
    if (!isOpen(q))
      throw new BusinessRuleError('Chỉ sửa danh sách đoàn khi báo giá đã xác nhận và chưa hoàn tất.');
    return q;
  }

  /** Nhân viên visa chọn dịch vụ visa (UC-D03); Sale chỉ xem. */
  async function loadForVisa(executor: Executor, user: AuthUser, quotationId: number) {
    const q = await load(executor, quotationId);
    if (!(await isVisaStaff(executor, user)))
      throw new ForbiddenError('Chỉ nhân viên visa (bộ phận Xe–Visa) được cập nhật visa.');
    if (!isOpen(q)) throw new BusinessRuleError('Chỉ cập nhật visa khi báo giá đã xác nhận và chưa hoàn tất.');
    return q;
  }

  async function checkVisaService(executor: Executor, visaServiceId: number, visaTypeId: number | null) {
    const s = await repo.findVisaService(executor, visaServiceId);
    if (!s) throw new NotFoundError('dịch vụ visa', visaServiceId);
    if (s.supplierStatus !== 'ACTIVE') throw new BusinessRuleError('NCC của dịch vụ visa này đã ngừng hoạt động.');
    if (visaTypeId !== null && s.visaTypeId !== visaTypeId)
      throw new BusinessRuleError('Dịch vụ visa không đúng loại visa khách đã chọn.');
    return s;
  }

  return {
    async list(user: AuthUser, quotationId: number): Promise<GuestListDto> {
      const q = await load(db, quotationId);
      const rows = await repo.list(db, quotationId);
      const visaStaff = await isVisaStaff(db, user);
      const seeFull = isOwner(user, q) || visaStaff;

      const guests: GuestDto[] = rows.map((g) => ({
        id: g.id,
        fullName: g.fullName,
        gender: g.gender as GuestDto['gender'],
        dateOfBirth: seeFull ? g.dateOfBirth : null,
        nationalityCountryId: g.nationalityCountryId,
        nationalityName: g.nationalityName,
        passportNumber: g.passportNumber && !seeFull ? mask(g.passportNumber) : g.passportNumber,
        passportMasked: !!g.passportNumber && !seeFull,
        passportIssuedOn: seeFull ? g.passportIssuedOn : null,
        passportExpiresOn: seeFull ? g.passportExpiresOn : null,
        passportWarning: passportWarning(g.passportExpiresOn, q.startDate, q.endDate),
        visaTypeId: g.visaTypeId,
        visaTypeName: g.visaTypeName,
        visaServiceId: g.visaServiceId,
        visaServiceName: g.visaServiceName,
        visaSupplierName: g.visaSupplierName,
        specialRequests: g.specialRequests,
        specialNote: g.specialNote,
      }));

      const specialRequests: Record<string, number> = {};
      const byType = new Map<number, { visaTypeId: number; name: string; count: number }>();
      for (const g of guests) {
        for (const r of g.specialRequests) specialRequests[r] = (specialRequests[r] ?? 0) + 1;
        if (g.visaTypeId) {
          const t = byType.get(g.visaTypeId) ?? { visaTypeId: g.visaTypeId, name: g.visaTypeName ?? '', count: 0 };
          byType.set(g.visaTypeId, { ...t, count: t.count + 1 });
        }
      }
      const visaGuests = guests.filter((g) => g.visaTypeId);
      return {
        quotation: {
          id: q.id,
          quotationNumber: q.quotationNumber,
          versionNumber: q.versionNumber,
          status: q.status,
          fulfilmentStage: q.fulfilmentStage,
          startDate: q.startDate,
          endDate: q.endDate,
          tourName: q.tourName,
          partnerName: q.partnerName,
        },
        guests,
        summary: {
          count: guests.length,
          expected: q.payingGuestCount + q.focGuestCount,
          specialRequests,
          visaGuests: visaGuests.length,
          visaPending: visaGuests.filter((g) => !g.visaServiceId).length,
          byVisaType: [...byType.values()],
        },
        canEditRoster: isOwner(user, q) && isOpen(q),
        canEditVisa: visaStaff && isOpen(q),
      };
    },

    /** Thêm một hoặc nhiều khách (form hoặc dán/nhập từ Excel). Trùng số hộ chiếu thì từ chối cả lô. */
    add: (user: AuthUser, quotationId: number, guests: GuestInput[]) =>
      runInTx(user.id, async (trx) => {
        await loadForRoster(trx, user, quotationId);
        const dup = duplicatePassports(guests, await repo.existingPassports(trx, quotationId));
        if (dup.length) throw new ConflictError(`Số hộ chiếu đã có trong đoàn: ${dup.join(', ')}`, { duplicates: dup });
        const first = await repo.nextSortOrder(trx, quotationId);
        const ids = await repo.insertMany(trx, quotationId, first, guests.map(toRow));
        return { added: ids.length };
      }),

    /** Sửa khách. Đổi loại visa hoặc quốc tịch thì DB tự bỏ dịch vụ visa đã chọn (nhân viên visa chọn lại). */
    update: (user: AuthUser, quotationId: number, guestId: number, guest: GuestInput) =>
      runInTx(user.id, async (trx) => {
        await loadForRoster(trx, user, quotationId);
        if (!(await repo.findGuest(trx, quotationId, guestId))) throw new NotFoundError('khách', guestId);
        const dup = duplicatePassports([guest], await repo.existingPassports(trx, quotationId, guestId));
        if (dup.length) throw new ConflictError(`Số hộ chiếu đã có trong đoàn: ${dup.join(', ')}`, { duplicates: dup });
        await repo.update(trx, guestId, toRow(guest));
      }),

    remove: (user: AuthUser, quotationId: number, guestId: number) =>
      runInTx(user.id, async (trx) => {
        await loadForRoster(trx, user, quotationId);
        if (!(await repo.findGuest(trx, quotationId, guestId))) throw new NotFoundError('khách', guestId);
        await repo.remove(trx, guestId);
      }),

    visaTypes: () => repo.availableVisaTypes(db),

    /** Dịch vụ visa của NCC có sẵn, đúng loại; đánh dấu dịch vụ xử lý không kịp ngày đi. */
    async visaServices(quotationId: number, visaTypeId: number, countryId?: number) {
      const q = await load(db, quotationId);
      const daysLeft = Math.floor((Date.parse(q.startDate) - Date.parse(today())) / 86_400_000);
      const rows = await repo.visaServices(db, visaTypeId, q.startDate, countryId ?? null);
      return rows.map((s) => ({
        id: s.id,
        name: s.name,
        supplierId: s.supplierId,
        supplierName: s.supplierName,
        countryName: s.countryName,
        processingDays: s.processingDays,
        netPrice: s.netPrice === null ? null : Number(s.netPrice),
        currencyCode: s.currencyCode,
        late: s.processingDays !== null && s.processingDays > daysLeft,
      }));
    },

    setGuestVisaService: (user: AuthUser, quotationId: number, guestId: number, visaServiceId: number | null) =>
      runInTx(user.id, async (trx) => {
        await loadForVisa(trx, user, quotationId);
        const g = await repo.findGuest(trx, quotationId, guestId);
        if (!g) throw new NotFoundError('khách', guestId);
        if (visaServiceId !== null) {
          if (!g.visaTypeId) throw new BusinessRuleError('Khách này không làm visa qua BBK (chưa chọn loại visa).');
          await checkVisaService(trx, visaServiceId, g.visaTypeId);
        }
        await repo.setVisaService(trx, [guestId], visaServiceId);
      }),

    /** "Áp cho cả đoàn": mọi khách cùng loại visa (cùng quốc tịch nếu dịch vụ chỉ dành cho một quốc tịch). */
    applyVisaService: (user: AuthUser, quotationId: number, visaTypeId: number, visaServiceId: number) =>
      runInTx(user.id, async (trx) => {
        await loadForVisa(trx, user, quotationId);
        const s = await checkVisaService(trx, visaServiceId, visaTypeId);
        const ids = (await repo.guestIdsForVisaType(trx, quotationId, visaTypeId, s.countryId)).map((r) => r.id);
        if (ids.length) await repo.setVisaService(trx, ids, visaServiceId);
        return { updated: ids.length };
      }),

    async visaQueue(user: AuthUser) {
      if (!(await isVisaStaff(db, user)))
        throw new ForbiddenError('Chỉ nhân viên visa (bộ phận Xe–Visa) xem được hàng việc visa.');
      const rows = await repo.visaQueue(db);
      return rows.map((r) => ({ ...r, visaGuests: Number(r.visaGuests), visaPending: Number(r.visaPending) }));
    },
  };
}

export type GuestsService = ReturnType<typeof createGuestsService>;
