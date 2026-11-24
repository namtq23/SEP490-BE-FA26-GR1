import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import type { AuthUser } from '../../shared/auth-user.js';
import { BusinessRuleError, ConflictError, ForbiddenError } from '../../shared/errors/index.js';
import { guestsRepository as repo } from './guests.repository.js';
import type { GuestInput } from './guests.schemas.js';
import { createGuestsService, passportWarning } from './guests.service.js';

vi.mock('./guests.repository.js', () => ({
  guestsRepository: {
    findQuotation: vi.fn(),
    list: vi.fn(),
    findGuest: vi.fn(),
    nextSortOrder: vi.fn(),
    existingPassports: vi.fn(),
    insertMany: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    setVisaService: vi.fn(),
    availableVisaTypes: vi.fn(),
    visaServices: vi.fn(),
    findVisaService: vi.fn(),
    guestIdsForVisaType: vi.fn(),
    visaQueue: vi.fn(),
  },
}));

vi.mock('../prices/prices.repository.js', () => ({
  pricesRepository: {
    // Người 9 thuộc bộ phận Xe–Visa; người 11 là nhân viên Lưu trú (cũng có supplier.manage).
    repositoryAccess: vi.fn(async (_db: unknown, userId: number) =>
      userId === 9
        ? { roles: ['NHAN_VIEN_GIA'], departments: ['XE_VISA'] }
        : userId === 11
          ? { roles: ['NHAN_VIEN_GIA'], departments: ['LUU_TRU'] }
          : { roles: ['SALE'], departments: [] },
    ),
  },
}));

const sale: AuthUser = { id: 7, employeeCode: 'S1', permissions: new Set(['quotation.manage']) };
const otherSale: AuthUser = { id: 8, employeeCode: 'S2', permissions: new Set(['quotation.manage']) };
const visaStaff: AuthUser = { id: 9, employeeCode: 'V1', permissions: new Set(['supplier.manage']) };
const hotelStaff: AuthUser = { id: 11, employeeCode: 'L1', permissions: new Set(['supplier.manage']) };

const quotation = {
  id: 10,
  quotationNumber: 'BG-1',
  versionNumber: 1,
  tourName: 'Hạ Long 3N2Đ',
  partnerName: 'Đối tác A',
  status: 'CONFIRMED',
  fulfilmentStage: 'PREPARING',
  createdBy: 7,
  payingGuestCount: 2,
  focGuestCount: 0,
  startDate: '2027-01-10',
  endDate: '2027-01-12',
};

const guest = (over: Partial<GuestInput> = {}): GuestInput => ({
  fullName: 'LI WEI',
  gender: 'M',
  dateOfBirth: '1990-01-01',
  nationalityCountryId: 1,
  passportNumber: 'E1234567',
  passportIssuedOn: '2020-01-01',
  passportExpiresOn: '2030-01-01',
  visaTypeId: 3,
  specialRequests: ['VEGETARIAN'],
  specialNote: null,
  ...over,
});

const row = {
  id: 1,
  sortOrder: 1,
  fullName: 'LI WEI',
  gender: 'M',
  dateOfBirth: '1990-01-01',
  nationalityCountryId: 1,
  nationalityName: 'Trung Quốc',
  passportNumber: 'E1234567',
  passportIssuedOn: '2020-01-01',
  passportExpiresOn: '2027-03-01',
  visaTypeId: 3,
  visaTypeName: 'E-visa',
  visaServiceId: null,
  visaServiceName: null,
  visaSupplierName: null,
  specialRequests: ['VEGETARIAN'],
  specialNote: null,
};

const setup = () => {
  const tx = fakeTxRunner();
  return { s: createGuestsService({ db: fakeDb, runInTx: tx.runInTx, today: () => '2027-01-01' }), tx };
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(repo.findQuotation).mockResolvedValue(quotation);
  vi.mocked(repo.list).mockResolvedValue([row]);
  vi.mocked(repo.existingPassports).mockResolvedValue(new Set());
  vi.mocked(repo.nextSortOrder).mockResolvedValue(1);
  vi.mocked(repo.insertMany).mockResolvedValue([{ id: 1 }]);
  vi.mocked(repo.findGuest).mockResolvedValue({ id: 1, visaTypeId: 3, nationalityCountryId: 1 });
  vi.mocked(repo.findVisaService).mockResolvedValue({ id: 50, visaTypeId: 3, countryId: null, supplierStatus: 'ACTIVE' });
  vi.mocked(repo.guestIdsForVisaType).mockResolvedValue([{ id: 1 }, { id: 2 }]);
});

describe('guests.service (UC-D02, UC-D03)', () => {
  it('shows the full passport to the owning Sale and to visa staff, masked to others', async () => {
    const own = await setup().s.list(sale, 10);
    expect(own.guests[0]).toMatchObject({ passportNumber: 'E1234567', passportMasked: false, dateOfBirth: '1990-01-01' });
    const staff = await setup().s.list(visaStaff, 10);
    expect(staff.guests[0]!.passportNumber).toBe('E1234567');
    const hotel = await setup().s.list(hotelStaff, 10);
    expect(hotel.guests[0]!.passportMasked).toBe(true);
    const other = await setup().s.list(otherSale, 10);
    expect(other.guests[0]).toMatchObject({ passportNumber: '••••4567', passportMasked: true, dateOfBirth: null });
  });

  it('summarises the roster and who may edit', async () => {
    const res = await setup().s.list(sale, 10);
    expect(res.summary).toMatchObject({ count: 1, expected: 2, visaGuests: 1, visaPending: 1 });
    expect(res.summary.specialRequests).toEqual({ VEGETARIAN: 1 });
    expect(res.summary.byVisaType).toEqual([{ visaTypeId: 3, name: 'E-visa', count: 1 }]);
    expect(res).toMatchObject({ canEditRoster: true, canEditVisa: false });
    expect((await setup().s.list(visaStaff, 10)).canEditVisa).toBe(true);
  });

  it('warns when the passport expires within 6 months of departure', () => {
    expect(passportWarning('2027-03-01', '2027-01-10', '2027-01-12')).toMatch(/dưới 6 tháng/);
    expect(passportWarning('2027-01-11', '2027-01-10', '2027-01-12')).toMatch(/trước ngày kết thúc/);
    expect(passportWarning('2030-01-01', '2027-01-10', '2027-01-12')).toBeNull();
  });

  it('adds guests inside the owner transaction', async () => {
    const { s, tx } = setup();
    expect(await s.add(sale, 10, [guest()])).toEqual({ added: 1 });
    expect(repo.insertMany).toHaveBeenCalledWith(expect.anything(), 10, 1, [
      expect.objectContaining({ fullName: 'LI WEI', passportNumber: 'E1234567', visaTypeId: 3 }),
    ]);
    expect(tx.actors).toEqual([7]);
  });

  it('rejects duplicate passports within the batch or against the roster', async () => {
    await expect(
      setup().s.add(sale, 10, [guest(), guest({ fullName: 'B', passportNumber: 'e1234567' })]),
    ).rejects.toBeInstanceOf(ConflictError);
    vi.mocked(repo.existingPassports).mockResolvedValueOnce(new Set(['E1234567']));
    await expect(setup().s.add(sale, 10, [guest()])).rejects.toBeInstanceOf(ConflictError);
    expect(repo.insertMany).not.toHaveBeenCalled();
  });

  it('lets only the owning Sale edit the roster, and not once the quotation is done', async () => {
    await expect(setup().s.add(otherSale, 10, [guest()])).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setup().s.add(visaStaff, 10, [guest()])).rejects.toBeInstanceOf(ForbiddenError);
    vi.mocked(repo.findQuotation).mockResolvedValueOnce({ ...quotation, fulfilmentStage: 'DONE' });
    await expect(setup().s.add(sale, 10, [guest()])).rejects.toBeInstanceOf(BusinessRuleError);
  });

  it('lets only Xe–Visa staff pick a visa service, matching the guest visa type', async () => {
    await expect(setup().s.setGuestVisaService(sale, 10, 1, 50)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setup().s.setGuestVisaService(hotelStaff, 10, 1, 50)).rejects.toBeInstanceOf(ForbiddenError);
    await setup().s.setGuestVisaService(visaStaff, 10, 1, 50);
    expect(repo.setVisaService).toHaveBeenCalledWith(expect.anything(), [1], 50);

    vi.mocked(repo.findVisaService).mockResolvedValueOnce({ id: 51, visaTypeId: 4, countryId: null, supplierStatus: 'ACTIVE' });
    await expect(setup().s.setGuestVisaService(visaStaff, 10, 1, 51)).rejects.toBeInstanceOf(BusinessRuleError);
  });

  it('refuses a visa service for a guest who does not use BBK for the visa', async () => {
    vi.mocked(repo.findGuest).mockResolvedValueOnce({ id: 1, visaTypeId: null, nationalityCountryId: 1 });
    await expect(setup().s.setGuestVisaService(visaStaff, 10, 1, 50)).rejects.toBeInstanceOf(BusinessRuleError);
  });

  it('applies one visa service to every guest of that visa type', async () => {
    expect(await setup().s.applyVisaService(visaStaff, 10, 3, 50)).toEqual({ updated: 2 });
    expect(repo.guestIdsForVisaType).toHaveBeenCalledWith(expect.anything(), 10, 3, null);
    expect(repo.setVisaService).toHaveBeenCalledWith(expect.anything(), [1, 2], 50);
  });

  it('flags visa services that cannot finish before departure', async () => {
    vi.mocked(repo.visaServices).mockResolvedValueOnce([
      { id: 50, name: 'E-visa 3 ngày', visaTypeId: 3, processingDays: 3, countryId: null, countryName: null, supplierId: 2, supplierName: 'NCC A', netPrice: 25, currencyCode: 'USD' },
      { id: 51, name: 'E-visa 15 ngày', visaTypeId: 3, processingDays: 15, countryId: null, countryName: null, supplierId: 2, supplierName: 'NCC A', netPrice: 10, currencyCode: 'USD' },
    ]);
    const res = await setup().s.visaServices(10, 3);
    expect(res.map((r) => r.late)).toEqual([false, true]);
  });
});
