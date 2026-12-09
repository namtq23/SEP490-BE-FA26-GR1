import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql, type Transaction } from 'kysely';
import type { DB } from '../../src/db/database.js';
import type { TxRunner } from '../../src/db/transaction.js';
import { withTransaction } from '../../src/db/transaction.js';
import { createTourQuotationService } from '../../src/modules/tours/tour-quotation.service.js';
import { toursRepository } from '../../src/modules/tours/tours.repository.js';
import { createQuotationsService } from '../../src/modules/quotations/quotations.service.js';
import { createQuotationItemsService } from '../../src/modules/quotations/quotation-items.service.js';
import { quotationsRepository } from '../../src/modules/quotations/quotations.repository.js';
import { quotationItemsRepository } from '../../src/modules/quotations/quotation-items.repository.js';
import { quotationVersioningRepository } from '../../src/modules/quotations/quotation-versioning.repository.js';
import { pricesRepository } from '../../src/modules/prices/prices.repository.js';
import { tourResourcesRepository } from '../../src/modules/tours/tour-resources.repository.js';
import { tourDaysRepository } from '../../src/modules/tours/tour-days.repository.js';
import { createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

describe('Tour → private group → quotation', () => {
  let ctx: E2EContext;
  let token: string;
  beforeAll(async () => {
    ctx = createE2EContext();
    token = await login(ctx.app, 'SALE-01');
  });
  afterAll(async () => {
    await ctx?.database.close();
  });
  // Entire scenario rolls back: physical quotation deletion is intentionally forbidden by DB.
  async function scenario(fn: (trx: Transaction<DB>) => Promise<void>) {
    const rollback = new Error('ROLLBACK_TOUR_FLOW_FIXTURE');
    try {
      await withTransaction(ctx.database.db, 2, async (trx) => {
        await fn(trx);
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    }
  }
  async function setup(trx: Transaction<DB>) {
    const suffix = uniqueSuffix();
    const p = await trx
      .insertInto('partnerAgent')
      .values((eb) => ({
        ownerUserId: eb.selectFrom('appUser').select('id').where('employeeCode', '=', 'SALE-01'),
        code: `TF-${suffix}`,
        name: 'Tour flow fixture',
      }))
      .returning('id')
      .executeTakeFirstOrThrow();
    const segment = await trx
      .insertInto('marketSegment')
      .values({ code: `TF_${suffix}`, name: 'Tour flow fixture' })
      .returning('id')
      .executeTakeFirstOrThrow();
    const tourId = await toursRepository.create(trx, 2, {
      name: 'Template isolation',
      durationDays: 2,
      dayTitles: ['A', 'B'],
    });
    // Tour Hoàn tất mới dùng chung được cho seller khác.
    await toursRepository.setStatus(trx, tourId, 'ACTIVE');
    const days = await toursRepository.days(trx, tourId);
    const item = await trx
      .insertInto('tourItem')
      .values({
        tourDayId: days[0]!.id,
        itemOrder: 1,
        description: 'Bữa trưa',
        serviceCategory: 'DINING',
        quantity: 20,
        unit: 'khách/bữa',
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    const runInTx: TxRunner = (_actor, fn) => fn(trx);
    const repos = { db: trx, runInTx, quotations: quotationsRepository, items: quotationItemsRepository };
    const quotes = createQuotationsService({ ...repos, versioning: quotationVersioningRepository });
    const edit = createQuotationItemsService({ ...repos, prices: pricesRepository });
    const tours = createTourQuotationService(trx, runInTx);
    const input = {
      partnerAgentId: p.id,
      marketSegmentId: segment.id,
      startDate: '2027-02-01',
      validUntil: '2027-01-31',
      payingGuestCount: 20,
      focGuestCount: 1,
      currencyCode: 'USD' as const,
      exchangeRate: 26000,
      markupPercent: 15,
      singleRoomSupplement: null,
      isNoShopping: true,
      flightInfo: 'VN test',
      items: [
        {
          tourItemId: item.id,
          quantity: 21,
          unit: 'khách/bữa',
          occurrenceCount: 1,
          supplierFocQuantity: 1,
          servicePriceId: null,
        },
      ],
    };
    return { tourId, tours, quotes, edit, input, itemId: item.id };
  }
  it('validates endpoint input and authentication', async () => {
    await request(ctx.app).get('/api/v1/tours/1/price-preview').expect(401);
    await request(ctx.app)
      .get('/api/v1/tours/1/price-preview')
      .set('authorization', `Bearer ${token}`)
      .query({ startDate: 'x' })
      .expect(400);
    await request(ctx.app).post('/api/v1/tours/1/quotations').send({}).expect(401);
    await request(ctx.app)
      .post('/api/v1/tours/1/quotations')
      .set('authorization', `Bearer ${token}`)
      .send({})
      .expect(400);
  });
  it('creates separate copies per group, preserves template and tracks missing prices', async () =>
    scenario(async (trx) => {
      const s = await setup(trx);
      const a = await s.tours.create(2, s.tourId, s.input),
        b = await s.tours.create(2, s.tourId, s.input);
      expect(a.tourId).not.toBe(s.tourId);
      expect(b.tourId).not.toBe(a.tourId);
      expect(a.sourceTourId).toBe(s.tourId);
      expect(a.items[0]!.tourItemId).not.toBe(s.itemId);
      expect(a.unpricedItemIds).toEqual([a.items[0]!.id]);
      expect(a.items[0]!.isApplied).toBe(false);
      expect(a.endDate).toBe('2027-02-02');
      expect(a.items[0]!.costQuantity).toBe(20);
      await s.edit.saveDay(2, a.id, {
        dayNumber: 1,
        title: 'Only group A',
        description: 'Chương trình thay đổi',
      });
      expect((await s.quotes.get(a.id)).itinerary[0]!.title).toBe('Only group A');
      expect((await s.quotes.get(b.id)).itinerary[0]!.title).toBe('A');
      expect((await toursRepository.days(trx, s.tourId))[0]!.title).toBe('A');
      expect(await s.tours.list(2, s.tourId)).toHaveLength(2);
      // Tour mẫu đã dùng tạo báo giá thì không được xoá (DELETE /tours/:id trả 409).
      expect(await toursRepository.derivedQuotationCount(trx, s.tourId)).toBe(2);
    }));
  it('copies day area and nights into each program and edits them per quotation (UC-T04)', async () =>
    scenario(async (trx) => {
      const s = await setup(trx);
      const country = await trx.selectFrom('country').select('id').executeTakeFirstOrThrow();
      const [hn, hl] = await Promise.all(
        ['Hà Nội T04', 'Hạ Long T04'].map((name, i) =>
          trx
            .insertInto('administrativeArea')
            .values({
              countryId: country.id,
              code: `T04-FLOW-${i}-${Date.now()}`,
              name,
              areaType: 'PROVINCE',
            })
            .returning('id')
            .executeTakeFirstOrThrow(),
        ),
      );
      await trx
        .updateTable('tourDay')
        .set({ administrativeAreaId: hn!.id, nights: 1 })
        .where('tourId', '=', s.tourId)
        .where('dayNumber', '=', 1)
        .execute();
      const a = await s.tours.create(2, s.tourId, s.input);
      const b = await s.tours.create(2, s.tourId, s.input);
      expect(a.itinerary[0]).toMatchObject({
        administrativeAreaId: hn!.id,
        areaName: 'Hà Nội T04',
        nights: 1,
      });
      expect(a.itinerary[1]).toMatchObject({ administrativeAreaId: null, areaName: null, nights: 0 });
      await s.edit.saveDay(2, a.id, {
        dayNumber: 1,
        title: 'A',
        description: null,
        administrativeAreaId: hl!.id,
        nights: 2,
      });
      expect((await s.quotes.get(a.id)).itinerary[0]).toMatchObject({ areaName: 'Hạ Long T04', nights: 2 });
      // Không gửi khu vực / số đêm: giữ nguyên.
      await s.edit.saveDay(2, a.id, { dayNumber: 1, title: 'A2', description: null });
      expect((await s.quotes.get(a.id)).itinerary[0]).toMatchObject({
        title: 'A2',
        areaName: 'Hạ Long T04',
        nights: 2,
      });
      // Báo giá khác và tour mẫu không bị ảnh hưởng.
      expect((await s.quotes.get(b.id)).itinerary[0]).toMatchObject({ areaName: 'Hà Nội T04', nights: 1 });
      expect((await toursRepository.days(trx, s.tourId))[0]).toMatchObject({
        areaName: 'Hà Nội T04',
        nights: 1,
      });
      await expect(
        s.edit.saveDay(2, a.id, {
          dayNumber: 1,
          title: 'A',
          description: null,
          administrativeAreaId: 999999999,
        }),
      ).rejects.toThrow('Khu vực không tồn tại');
    }));
  it('carries the meals of a template item into the program and returns them in the detail (UC-T03)', async () =>
    scenario(async (trx) => {
      const s = await setup(trx);
      await trx
        .updateTable('tourItem')
        .set({ meals: ['L', 'D'] })
        .where('id', '=', s.itemId)
        .execute();
      const q = await s.tours.create(2, s.tourId, s.input);
      expect(q.items[0]!.meals).toEqual(['L', 'D']);
      expect((await s.quotes.get(q.id)).items[0]!.meals).toEqual(['L', 'D']);
    }));
  it('deletes an unsent draft quotation (soft) and stops counting it against the template', async () =>
    scenario(async (trx) => {
      const s = await setup(trx);
      const q = await s.tours.create(2, s.tourId, s.input);
      expect(await toursRepository.derivedQuotationCount(trx, s.tourId)).toBe(1);
      await expect(s.quotes.remove(1, q.id)).rejects.toMatchObject({ statusCode: 403 });
      await s.quotes.remove(2, q.id);
      await expect(s.quotes.get(q.id)).rejects.toMatchObject({ statusCode: 404 });
      expect(await toursRepository.derivedQuotationCount(trx, s.tourId)).toBe(0);
    }));
  it('blocks sending pending prices, permits confirmed zero price and isolates revisions', async () =>
    scenario(async (trx) => {
      const s = await setup(trx);
      const q = await s.tours.create(2, s.tourId, s.input);
      await expect(s.quotes.send({ id: 2, canSendDirect: true }, q.id)).rejects.toThrow('chờ giá');
      await expect(
        s.edit.saveDay(1, q.id, { dayNumber: 1, title: 'Not owner', description: null }),
      ).rejects.toMatchObject({ statusCode: 403 });
      const priced = await s.edit.updateItem(2, q.id, q.items[0]!.id, {
        priceSource: 'ESTIMATE',
        sourceUnitPrice: 0,
        sourceCurrencyCode: 'USD',
        conversionRate: 1,
        baseCostUnitPrice: 0,
        unitPrice: 0,
        isApplied: true,
      });
      expect(priced.unpricedItemIds).toEqual([]);
      const revision = await s.quotes.createVersion(2, q.id, {});
      expect(revision.sourceTourId).toBe(s.tourId);
      expect(revision.tourId).not.toBe(q.tourId);
    }));
  it('keeps the approved version applied until a newer version is confirmed', async () =>
    scenario(async (trx) => {
      const s = await setup(trx);
      const q = await s.tours.create(2, s.tourId, s.input);
      await s.edit.updateItem(2, q.id, q.items[0]!.id, {
        priceSource: 'ESTIMATE',
        sourceUnitPrice: 10,
        sourceCurrencyCode: 'USD',
        conversionRate: 1,
        baseCostUnitPrice: 10,
        unitPrice: 12,
        isApplied: true,
      });
      await s.quotes.send({ id: 2, canSendDirect: true }, q.id);
      await s.quotes.confirm(2, q.id);
      const v2 = await s.quotes.createVersion(2, q.id, {});
      expect(v2).toMatchObject({ status: 'DRAFT', versionNumber: 2 });
      expect(await s.quotes.history(v2.id)).toMatchObject({ latestVersionId: v2.id, appliedVersionId: q.id });
      await s.edit.saveDay(2, v2.id, { dayNumber: 1, title: 'Changed only in v2', description: null });
      await s.edit.updateItem(2, v2.id, v2.items[0]!.id, { unitPrice: 14 });
      await s.quotes.send({ id: 2, canSendDirect: true }, v2.id);
      expect((await s.quotes.history(q.id)).appliedVersionId).toBe(q.id);
      await s.quotes.confirm(2, v2.id);
      const summary = await s.quotes.history(q.id);
      expect(summary.appliedVersionId).toBe(v2.id);
      expect(summary.versions.map((v) => v.status)).toEqual(['CONFIRMED', 'CONFIRMED']);
      expect(summary.versions[0]!.createdByName).not.toBe('');
      const v3 = await s.quotes.createVersion(2, q.id, {});
      expect(v3).toMatchObject({ versionNumber: 3, status: 'DRAFT' });
      expect(v3.itinerary[0]!.title).toBe('A');
      expect(v3.items[0]!.unitPrice).toBe(12);
      expect((await s.quotes.history(v3.id)).appliedVersionId).toBe(v2.id);
      // Reusing an old approval goes through a new send/confirm, preserving old history.
      await s.quotes.send({ id: 2, canSendDirect: true }, v3.id);
      await s.quotes.confirm(2, v3.id);
      expect((await s.quotes.history(q.id)).appliedVersionId).toBe(v3.id);
      expect((await s.quotes.get(v2.id)).items[0]!.unitPrice).toBe(14);
      // Direct selection reuses the original ID, without creating a version or altering snapshots.
      const original = await s.quotes.get(q.id);
      const selected = await s.quotes.applyVersion(2, q.id);
      expect(selected).toMatchObject({
        id: q.id,
        status: 'CONFIRMED',
        appliedVersionId: q.id,
        appliedVersionNumber: 1,
      });
      expect(selected.items).toEqual(original.items);
      expect(selected.confirmedAt).toEqual(original.confirmedAt);
      expect(selected.sentAt).toEqual(original.sentAt);
      const after = await s.quotes.history(v3.id);
      expect(after).toMatchObject({ latestVersionId: v3.id, appliedVersionId: q.id });
      expect(after.versions).toHaveLength(3);
      const rows = await s.quotes.list(2, { page: 1, pageSize: 100, search: q.quotationNumber });
      expect(rows.data.every((r) => r.appliedVersionId === q.id)).toBe(true);
      const application = await trx
        .selectFrom('quotationApplication')
        .selectAll()
        .where('quotationNumber', '=', q.quotationNumber)
        .executeTakeFirstOrThrow();
      const audit = await trx
        .selectFrom('auditLog')
        .selectAll()
        .where('entityName', '=', 'quotation_application')
        .where('recordId', '=', application.id)
        .orderBy('id', 'desc')
        .execute();
      expect(audit[0]!.userId).toBe(2);
      expect(audit[0]!.newData).toMatchObject({ versionNumber: 1, selectedBy: 2 });
      await s.quotes.applyVersion(2, q.id);
      const auditAgain = await trx
        .selectFrom('auditLog')
        .select('id')
        .where('entityName', '=', 'quotation_application')
        .where('recordId', '=', application.id)
        .execute();
      expect(auditAgain).toHaveLength(audit.length);
      await expect(s.quotes.applyVersion(1, q.id)).rejects.toMatchObject({ statusCode: 403 });
      const v4 = await s.quotes.createVersion(2, v3.id, {});
      const v5 = await s.quotes.createVersion(2, v3.id, {});
      expect((await s.quotes.history(v4.id)).appliedVersionId).toBe(q.id);
      await expect(s.quotes.applyVersion(2, v4.id)).rejects.toMatchObject({ statusCode: 422 });
      await s.quotes.send({ id: 2, canSendDirect: true }, v4.id);
      await expect(s.quotes.applyVersion(2, v4.id)).rejects.toMatchObject({ statusCode: 422 });
      await s.quotes.send({ id: 2, canSendDirect: true }, v5.id);
      await s.quotes.confirm(2, v5.id);
      // A sent older version may also be chosen by confirming it, irrespective of numeric order.
      await s.quotes.confirm(2, v4.id);
      expect((await s.quotes.history(q.id)).appliedVersionId).toBe(v4.id);
      // Đoàn (0037) đi theo bản áp dụng v4: phải huỷ đoàn trước khi lưu trữ bản đó.
      const group = await trx
        .selectFrom('travelGroup')
        .select(['id', 'status'])
        .where('quotationId', '=', v4.id)
        .executeTakeFirstOrThrow();
      expect(group.status).toBe('PREPARING');
      await sql`select bbk_travel.set_travel_group_status(${group.id}, 'CANCELLED', 'Lưu trữ bản áp dụng', 2)`.execute(
        trx,
      );
      await trx
        .updateTable('quotation')
        .set({ status: 'ARCHIVED', archivedAt: new Date() })
        .where('id', '=', v4.id)
        .execute();
      expect((await s.quotes.history(q.id)).appliedVersionId).toBeNull();
      await expect(s.quotes.applyVersion(2, v4.id)).rejects.toMatchObject({ statusCode: 422 });
      await expect(s.quotes.createVersion(1, q.id, {})).rejects.toMatchObject({ statusCode: 403 });
    }));
  it('switches suppliers atomically, keeps quantities and isolates template and other versions', async () =>
    scenario(async (trx) => {
      const s = await setup(trx);
      const q = await s.tours.create(2, s.tourId, s.input);
      async function dining(label: string, active = true, validTo = '2027-02-28') {
        const supplier = await trx
          .insertInto('supplier')
          .values({ code: `SW-${label}-${uniqueSuffix()}`, name: label, serviceCategory: 'DINING' })
          .returning('id')
          .executeTakeFirstOrThrow();
        const restaurant = await trx
          .insertInto('restaurant')
          .values({ supplierId: supplier.id, name: label })
          .returning('id')
          .executeTakeFirstOrThrow();
        const menu = await trx
          .insertInto('menuPackage')
          .values({ restaurantId: restaurant.id, name: 'Menu' })
          .returning('id')
          .executeTakeFirstOrThrow();
        const price = await trx
          .insertInto('servicePrice')
          .values({
            menuPackageId: menu.id,
            unitPrice: 10,
            currencyCode: 'USD',
            pricingUnit: 'PERSON',
            validFrom: '2027-01-01',
            validTo,
            updatedBy: 2,
            isActive: active,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        return { supplierId: supplier.id, menuId: menu.id, priceId: price.id };
      }
      const a = await dining('A'),
        b = await dining('B');
      const lineId = q.items[0]!.id;
      await s.edit.updateItem(2, q.id, lineId, {
        resource: { category: 'DINING', id: a.menuId },
        servicePriceId: a.priceId,
        name: 'Menu A',
        priceSource: 'REPOSITORY',
        quantity: 21,
        supplierFocQuantity: 1,
        occurrenceCount: 2,
        costQuantity: 20,
        saleQuantity: 21,
        unitPrice: 12,
        isApplied: true,
      });
      const version = await s.quotes.createVersion(2, q.id, {});
      const changed = await s.edit.updateItem(2, q.id, lineId, {
        resource: { category: 'DINING', id: b.menuId },
        servicePriceId: b.priceId,
        name: 'Menu B',
      });
      expect(changed.items[0]).toMatchObject({
        supplierId: b.supplierId,
        servicePriceId: b.priceId,
        dayNumber: 1,
        unit: 'PERSON',
        quantity: 21,
        supplierFocQuantity: 1,
        occurrenceCount: 2,
        costQuantity: 20,
        saleQuantity: 21,
      });
      expect((await s.quotes.get(version.id)).items[0]!.supplierId).toBe(a.supplierId);
      expect((await toursRepository.days(trx, s.tourId))[0]!.items[0]!.menuPackageId).toBeNull();
      await expect(
        s.edit.updateItem(2, q.id, lineId, {
          resource: { category: 'DINING', id: a.menuId },
          servicePriceId: b.priceId,
        }),
      ).rejects.toThrow('không thuộc dịch vụ');
      const hidden = await dining('Hidden', false),
        expired = await dining('Expired', true, '2027-01-31');
      for (const priceId of [hidden.priceId, expired.priceId])
        await expect(s.edit.updateItem(2, q.id, lineId, { servicePriceId: priceId })).rejects.toThrow(
          'không còn phù hợp',
        );
      // Legacy price picker also synchronizes the itinerary without a resource field.
      const legacy = await s.edit.updateItem(2, q.id, lineId, { servicePriceId: a.priceId });
      expect(legacy.items[0]!.supplierId).toBe(a.supplierId);
      const manual = await s.edit.updateItem(2, q.id, lineId, {
        resource: { category: 'DINING', id: b.menuId },
        servicePriceId: null,
        priceSource: 'ESTIMATE',
        name: 'Confirmed manual menu B',
        sourceUnitPrice: 11,
        sourceCurrencyCode: 'USD',
        conversionRate: 1,
        baseCostUnitPrice: 11,
      });
      expect(manual.items[0]).toMatchObject({ supplierId: b.supplierId, servicePriceId: null });
      const sent = await s.quotes.send({ id: 2, canSendDirect: true }, q.id);
      expect(sent.status).toBe('SENT');
      await expect(s.edit.updateItem(2, q.id, lineId, { servicePriceId: a.priceId })).rejects.toMatchObject({
        statusCode: 422,
      });
    }));
  it('uses supplier catalog IDs and one eligible resource price without changing the supplier', async () =>
    scenario(async (trx) => {
      const s = await setup(trx);
      const suffix = uniqueSuffix();
      const supplier = await trx
        .insertInto('supplier')
        .values({ code: `RES-${suffix}`, name: 'Resource fixture', serviceCategory: 'ACCOMMODATION' })
        .returning('id')
        .executeTakeFirstOrThrow();
      const hotel = await trx
        .insertInto('hotel')
        .values({ supplierId: supplier.id, name: 'Hotel fixture' })
        .returning('id')
        .executeTakeFirstOrThrow();
      const room = await trx
        .insertInto('roomType')
        .values({ hotelId: hotel.id, name: 'Twin fixture', maxOccupancy: 2 })
        .returning('id')
        .executeTakeFirstOrThrow();
      const catalog = await tourResourcesRepository.list(trx, supplier.id);
      expect(catalog.resources[0]!.id).toBe(room.id);
      await tourDaysRepository.save(trx, s.tourId, 2, {
        title: 'B',
        description: null,
        items: [
          {
            description: 'Hotel fixture · Twin fixture',
            serviceCategory: 'ACCOMMODATION',
            quantity: 10,
            unit: 'ROOM',
            resource: { category: 'ACCOMMODATION', id: room.id },
          },
        ],
      });
      const source = (await toursRepository.days(trx, s.tourId))[1]!.items[0]!;
      expect(source.roomTypeId).toBe(room.id);
      const price = await trx
        .insertInto('servicePrice')
        .values({
          roomTypeId: room.id,
          unitPrice: 100,
          currencyCode: 'USD',
          pricingUnit: 'ROOM',
          validFrom: '2027-02-01',
          validTo: '2027-02-28',
          updatedBy: 2,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      // Xem trước khớp đúng kết quả tạo báo giá: dòng KS có giá, bữa trưa chưa liên kết NCC.
      const preview = await s.tours.preview(2, s.tourId, {
        startDate: s.input.startDate,
        marketSegmentId: s.input.marketSegmentId,
      });
      expect(preview.find((p) => p.tourItemId === source.id)).toMatchObject({
        status: 'PRICED',
        dayNumber: 2,
        date: '2027-02-02',
        price: { id: price.id, netPrice: 100, currencyCode: 'USD', pricingUnit: 'ROOM' },
      });
      expect(preview.find((p) => p.tourItemId === s.itemId)!.status).toBe('NO_LINK');
      // Ngoài hiệu lực giá → không có giá.
      const outside = await s.tours.preview(2, s.tourId, {
        startDate: '2027-04-01',
        marketSegmentId: s.input.marketSegmentId,
      });
      expect(outside.find((p) => p.tourItemId === source.id)!.status).toBe('NO_PRICE');
      // Thêm giá thứ hai cùng hiệu lực → nhiều giá, không tự chọn.
      const second = await trx
        .insertInto('servicePrice')
        .values({
          roomTypeId: room.id,
          unitPrice: 120,
          currencyCode: 'USD',
          // DB cấm trùng hệt (cùng đơn vị + khoảng ngày) — khác đơn vị vẫn là 2 giá cùng khớp phòng.
          pricingUnit: 'PERSON',
          validFrom: '2027-02-01',
          validTo: '2027-02-28',
          updatedBy: 2,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      const ambiguous = await s.tours.preview(2, s.tourId, {
        startDate: s.input.startDate,
        marketSegmentId: s.input.marketSegmentId,
      });
      expect(ambiguous.find((p) => p.tourItemId === source.id)!.status).toBe('MULTIPLE');
      await trx.deleteFrom('servicePrice').where('id', '=', second.id).execute();
      const q = await s.tours.create(2, s.tourId, {
        ...s.input,
        items: [
          ...s.input.items,
          {
            tourItemId: source.id,
            quantity: 10,
            // Nhãn đơn vị của tour khác mã đơn vị của giá → dòng đã khớp giá phải lấy đơn vị của giá.
            unit: 'Phòng',
            occurrenceCount: 1,
            supplierFocQuantity: 0,
            servicePriceId: null,
          },
        ],
      });
      const hotelLine = q.items.find((item) => item.serviceCategory === 'ACCOMMODATION')!;
      expect(hotelLine.servicePriceId).toBe(price.id);
      expect(hotelLine.costUnitPrice).toBe(100);
      expect(hotelLine.unit).toBe('ROOM');
      expect(hotelLine.supplierId).toBe(supplier.id);
      expect(hotelLine.isApplied).toBe(true);
      expect(q.unpricedItemIds).not.toContain(hotelLine.id);
      const incompatible = await s.tours.create(2, s.tourId, {
        ...s.input,
        items: [
          ...s.input.items,
          {
            tourItemId: source.id,
            quantity: 10,
            unit: 'Bàn',
            occurrenceCount: 1,
            supplierFocQuantity: 0,
            servicePriceId: null,
          },
        ],
      });
      const pending = incompatible.items.find((item) => item.serviceCategory === 'ACCOMMODATION')!;
      expect(incompatible.unpricedItemIds).toContain(pending.id);
      expect(pending.servicePriceId).toBeNull();
      expect(pending.unit).toBe('Bàn');
      await expect(
        tourResourcesRepository.resolve(trx, { category: 'DINING', id: room.id }, 'ACCOMMODATION'),
      ).rejects.toThrow('không khớp');
    }));
  it('shares templates across sellers, keeps quotes private, rejects stale selections and ineligible prices', async () =>
    scenario(async (trx) => {
      const s = await setup(trx);
      // Tour mẫu dùng chung: seller khác tạo được báo giá, nhưng báo giá đó chỉ người tạo thấy.
      // Seller khác chỉ lập báo giá cho mã khách mình phụ trách (specs/truong-bp-sale §5).
      await expect(s.tours.create(1, s.tourId, s.input)).rejects.toMatchObject({ statusCode: 403 });
      const mine = await trx
        .insertInto('partnerAgent')
        .values({ code: `TF1-${uniqueSuffix()}`, name: 'Tour flow fixture 2', ownerUserId: 1 })
        .returning('id')
        .executeTakeFirstOrThrow();
      const foreign = await s.tours.create(1, s.tourId, { ...s.input, partnerAgentId: mine.id });
      expect(foreign.sourceTourId).toBe(s.tourId);
      expect((await s.tours.list(2, s.tourId)).map((q) => q.id)).not.toContain(foreign.id);
      expect((await s.tours.list(1, s.tourId)).map((q) => q.id)).toContain(foreign.id);
      // Tour trở lại Nháp: seller khác không còn thấy, cũng không tạo báo giá được.
      await toursRepository.setStatus(trx, s.tourId, 'DRAFT');
      await expect(s.tours.create(1, s.tourId, s.input)).rejects.toMatchObject({ statusCode: 404 });
      await expect(
        s.tours.preview(1, s.tourId, {
          startDate: s.input.startDate,
          marketSegmentId: s.input.marketSegmentId,
        }),
      ).rejects.toMatchObject({ statusCode: 404 });
      await toursRepository.setStatus(trx, s.tourId, 'ACTIVE');
      await expect(s.tours.create(2, s.tourId, { ...s.input, items: [] })).rejects.toThrow(
        'Danh sách dịch vụ',
      );
      await expect(
        s.tours.create(2, s.tourId, {
          ...s.input,
          items: [{ ...s.input.items[0]!, servicePriceId: 999999999 }],
        }),
      ).rejects.toThrow('không còn phù hợp');
    }));
});
