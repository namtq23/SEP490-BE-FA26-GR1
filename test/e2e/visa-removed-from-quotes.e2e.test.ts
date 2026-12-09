import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Transaction } from 'kysely';
import type { DB } from '../../src/db/database.js';
import type { TxRunner } from '../../src/db/transaction.js';
import { withTransaction } from '../../src/db/transaction.js';
import { createTourQuotationService } from '../../src/modules/tours/tour-quotation.service.js';
import { toursRepository } from '../../src/modules/tours/tours.repository.js';
import { tourDaysRepository } from '../../src/modules/tours/tour-days.repository.js';
import { tourResourcesRepository } from '../../src/modules/tours/tour-resources.repository.js';
import { createQuotationItemsService } from '../../src/modules/quotations/quotation-items.service.js';
import { quotationsRepository } from '../../src/modules/quotations/quotations.repository.js';
import { quotationItemsRepository } from '../../src/modules/quotations/quotation-items.repository.js';
import { pricesRepository } from '../../src/modules/prices/prices.repository.js';
import { createE2EContext, uniqueSuffix, type E2EContext } from './setup.js';

const SALE = 2;
const VISA_ERROR = /Visa không còn chọn/;

/**
 * UC-D09: visa không còn là dịch vụ chọn khi tạo tour / báo giá. Dữ liệu visa cũ giữ nguyên (xem, xoá),
 * nhưng không thêm mới, không mang sang tour nhân bản hay báo giá mới tạo từ tour.
 * Mỗi kịch bản chạy trong transaction rồi rollback (DB không cho xoá cứng báo giá).
 */
describe('E2E: UC-D09 visa removed from tour and quotation building', () => {
  let ctx: E2EContext;
  beforeAll(() => {
    ctx = createE2EContext();
  });
  afterAll(async () => {
    await ctx?.database.close();
  });

  async function scenario(fn: (trx: Transaction<DB>) => Promise<void>) {
    const rollback = new Error('ROLLBACK_UC_D09');
    try {
      await withTransaction(ctx.database.db, SALE, async (trx) => {
        await fn(trx);
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    }
  }

  /** Tour 1 ngày: một dòng ăn trưa + một dòng visa cũ (dữ liệu trước UC-D09), cùng NCC/giá visa. */
  async function setup(trx: Transaction<DB>) {
    const sfx = uniqueSuffix();
    const partner = await trx
      .insertInto('partnerAgent')
      .values({ ownerUserId: SALE, code: `VD-${sfx}`, name: 'Visa removal fixture' })
      .returning('id')
      .executeTakeFirstOrThrow();
    const segment = await trx
      .insertInto('marketSegment')
      .values({ code: `VD_${sfx}`, name: 'Visa removal fixture' })
      .returning('id')
      .executeTakeFirstOrThrow();
    const visaType = await trx.selectFrom('visaType').select('id').executeTakeFirstOrThrow();
    const supplier = await trx
      .insertInto('supplier')
      .values({ code: `VSUP-${sfx}`, name: 'NCC visa fixture', serviceCategory: 'VISA' })
      .returning('id')
      .executeTakeFirstOrThrow();
    const visaService = await trx
      .insertInto('visaService')
      .values({ supplierId: supplier.id, name: 'Visa du lịch 30 ngày', visaTypeId: visaType.id })
      .returning('id')
      .executeTakeFirstOrThrow();
    const contract = await trx
      .insertInto('priceContract')
      .values({
        supplierId: supplier.id,
        contractNumber: `VHD-${sfx}`,
        recordedBy: SALE,
        validFrom: '2026-01-01',
        validTo: '2028-12-31',
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    const visaPrice = await trx
      .insertInto('servicePrice')
      .values({
        priceContractId: contract.id,
        visaServiceId: visaService.id,
        unitPrice: 25,
        currencyCode: 'USD',
        pricingUnit: 'PERSON',
        validFrom: '2026-01-01',
        validTo: '2028-12-31',
        updatedBy: SALE,
      })
      .returning('id')
      .executeTakeFirstOrThrow();

    const tourId = await toursRepository.create(trx, SALE, {
      name: 'UC-D09 tour',
      durationDays: 1,
      dayTitles: ['A'],
    });
    await toursRepository.setStatus(trx, tourId, 'ACTIVE');
    const [day] = await toursRepository.days(trx, tourId);
    const lunch = await trx
      .insertInto('tourItem')
      .values({
        tourDayId: day!.id,
        itemOrder: 1,
        description: 'Bữa trưa',
        serviceCategory: 'DINING',
        quantity: 20,
        unit: 'PAX',
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    const oldVisa = await trx
      .insertInto('tourItem')
      .values({
        tourDayId: day!.id,
        itemOrder: 2,
        description: 'Visa (dữ liệu cũ)',
        serviceCategory: 'VISA',
        quantity: 20,
        unit: 'PAX',
        visaServiceId: visaService.id,
      })
      .returning('id')
      .executeTakeFirstOrThrow();

    const runInTx: TxRunner = (_actor, fn) => fn(trx);
    const edit = createQuotationItemsService({
      db: trx,
      runInTx,
      quotations: quotationsRepository,
      items: quotationItemsRepository,
      prices: pricesRepository,
    });
    const tours = createTourQuotationService(trx, runInTx);
    const quoteInput = (items: { tourItemId: number }[]) => ({
      partnerAgentId: partner.id,
      marketSegmentId: segment.id,
      startDate: '2027-03-01',
      validUntil: '2027-02-28',
      payingGuestCount: 20,
      focGuestCount: 0,
      currencyCode: 'USD' as const,
      exchangeRate: 26000,
      markupPercent: 15,
      singleRoomSupplement: null,
      isNoShopping: false,
      flightInfo: 'VN test',
      items: items.map((i) => ({
        tourItemId: i.tourItemId,
        quantity: 20,
        unit: 'PAX',
        occurrenceCount: 1,
        supplierFocQuantity: 0,
        servicePriceId: null,
      })),
    });
    return { tourId, day: day!, supplier, visaService, visaPrice, lunch, oldVisa, edit, tours, quoteInput };
  }

  it('the tour resource picker refuses visa suppliers', () =>
    scenario(async (trx) => {
      const s = await setup(trx);
      await expect(tourResourcesRepository.list(trx, s.supplier.id)).rejects.toThrow(VISA_ERROR);
    }));

  it('saving a tour day keeps old visa lines but refuses new ones', () =>
    scenario(async (trx) => {
      const s = await setup(trx);
      const keep = [
        {
          id: s.lunch.id,
          description: 'Bữa trưa',
          serviceCategory: 'DINING' as const,
          quantity: 20,
          unit: 'PAX',
        },
        {
          id: s.oldVisa.id,
          description: 'Visa (dữ liệu cũ)',
          serviceCategory: 'VISA' as const,
          quantity: 20,
          unit: 'PAX',
        },
      ];
      await tourDaysRepository.save(trx, s.tourId, 1, { title: 'A', description: null, items: keep });
      await expect(
        tourDaysRepository.save(trx, s.tourId, 1, {
          title: 'A',
          description: null,
          items: [...keep, { description: 'Visa mới', serviceCategory: 'VISA', quantity: 20, unit: 'PAX' }],
        }),
      ).rejects.toThrow(VISA_ERROR);
      await expect(
        tourDaysRepository.save(trx, s.tourId, 1, {
          title: 'A',
          description: null,
          items: [{ ...keep[0]!, serviceCategory: 'VISA' }, keep[1]!],
        }),
      ).rejects.toThrow(VISA_ERROR);
    }));

  it('duplicating a tour drops its old visa lines', () =>
    scenario(async (trx) => {
      const s = await setup(trx);
      const copyId = await toursRepository.duplicate(trx, SALE, s.tourId, {
        name: 'Bản sao',
        code: `CP-${uniqueSuffix()}`,
      });
      const [day] = await toursRepository.days(trx, copyId);
      expect(day!.items.map((i) => i.serviceCategory)).toEqual(['DINING']);
    }));

  it('quoting from a tour skips old visa lines in the preview, the quotation and its program', () =>
    scenario(async (trx) => {
      const s = await setup(trx);
      const preview = await s.tours.preview(SALE, s.tourId, {
        marketSegmentId: s.quoteInput([]).marketSegmentId,
        startDate: '2027-03-01',
        payingGuestCount: 20,
        focGuestCount: 0,
      });
      expect(preview.map((p) => p.tourItemId)).toEqual([s.lunch.id]);

      // Client cũ còn gửi cấu hình cho dòng visa: vẫn tạo được, dòng visa bị bỏ qua.
      const q = await s.tours.create(
        SALE,
        s.tourId,
        s.quoteInput([{ tourItemId: s.lunch.id }, { tourItemId: s.oldVisa.id }]),
      );
      expect(q.items.map((i) => i.name)).toEqual(['Bữa trưa']);
      const [programDay] = await toursRepository.days(trx, q.tourId);
      expect(programDay!.items.map((i) => i.serviceCategory)).toEqual(['DINING']);
      // Tour mẫu giữ nguyên dữ liệu cũ.
      const [templateDay] = await toursRepository.days(trx, s.tourId);
      expect(templateDay!.items).toHaveLength(2);
    }));

  it('a quotation refuses new visa lines; an old visa line can only be deleted', () =>
    scenario(async (trx) => {
      const s = await setup(trx);
      const q = await s.tours.create(SALE, s.tourId, s.quoteInput([{ tourItemId: s.lunch.id }]));
      const base = { name: 'Visa', quantity: 20, unit: 'PERSON', optionIds: [] as number[] };
      await expect(
        s.edit.addItem(SALE, q.id, { ...base, dayNumber: 1, serviceCategory: 'VISA' } as never),
      ).rejects.toThrow(VISA_ERROR);
      await expect(
        s.edit.addItem(SALE, q.id, { ...base, servicePriceId: s.visaPrice.id } as never),
      ).rejects.toThrow(VISA_ERROR);

      // Dòng visa có từ trước UC-D09.
      const old = await trx
        .insertInto('quotationItem')
        .values({
          quotationId: q.id,
          itemOrder: 9,
          name: 'Visa (cũ)',
          quantity: 20,
          costQuantity: 20,
          saleQuantity: 20,
          unit: 'PERSON',
          currencyCode: 'USD',
          servicePriceId: s.visaPrice.id,
          costUnitPrice: 25,
          baseCostUnitPrice: 25,
          unitPrice: 28,
          isApplied: false,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await expect(s.edit.updateItem(SALE, q.id, old.id, { quantity: 21 } as never)).rejects.toThrow(
        /Dòng visa cũ/,
      );
      const after = await s.edit.removeItem(SALE, q.id, old.id);
      expect(after.items.map((i) => i.name)).toEqual(['Bữa trưa']);
    }));
});
