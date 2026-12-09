import request from 'supertest';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadEnv } from '../../src/config/env.js';
import { withTransaction } from '../../src/db/transaction.js';
import { addDays, createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

/**
 * UC-T03 trong báo giá: Sale chọn bữa (B/L/D) khi thêm/sửa dịch vụ ăn uống ngay trong báo giá; bữa lưu trên
 * dòng lịch trình riêng của báo giá (tour_item.meals) để bản gửi khách in "Bữa ăn: Trưa · Tối".
 */
describe('E2E: meals on quotation items (UC-T03)', () => {
  let ctx: E2EContext;
  let sale: string;
  let ownerId: number;
  beforeAll(async () => {
    ctx = createE2EContext();
    sale = await login(ctx.app, 'SALE-01');
    ownerId = (await request(ctx.app).get('/api/v1/auth/me').auth(sale, { type: 'bearer' })).body.id;
  });
  afterAll(async () => ctx?.database.close());

  it('stores, edits and keeps meals; normalises by category; needs a day', async () => {
    const rollback = new Error('ROLLBACK_MEALS_FIXTURE');
    try {
      await withTransaction(ctx.database.db, ownerId, async (trx) => {
        const app = createApp({
          env: loadEnv({ ...process.env, NODE_ENV: 'test' }),
          db: trx,
          runInTx: (_actor, fn) => fn(trx),
          logger: pino({ level: 'silent' }),
        });
        const as = (r: request.Test) => r.auth(sale, { type: 'bearer' });
        const suffix = uniqueSuffix();
        const partner = await trx
          .insertInto('partnerAgent')
          .values((eb) => ({
            ownerUserId: eb.selectFrom('appUser').select('id').where('employeeCode', '=', 'SALE-01'),
            code: `MEAL-${suffix}`,
            name: 'Meals agent',
          }))
          .returning('id')
          .executeTakeFirstOrThrow();
        const segment = await trx
          .insertInto('marketSegment')
          .values({ code: `MEAL_${suffix}`, name: 'Meals' })
          .returning('id')
          .executeTakeFirstOrThrow();
        const tour = await trx
          .insertInto('tour')
          .values({ code: `MEAL-${suffix}`, name: 'Meals tour', durationDays: 2, createdBy: ownerId })
          .returning('id')
          .executeTakeFirstOrThrow();
        const quotation = await trx
          .insertInto('quotation')
          .values({
            quotationNumber: `MEAL-${suffix}`,
            versionNumber: 1,
            createdBy: ownerId,
            tourId: tour.id,
            partnerAgentId: partner.id,
            marketSegmentId: segment.id,
            startDate: addDays(30),
            endDate: addDays(31),
            validUntil: addDays(40),
            payingGuestCount: 20,
            currencyCode: 'USD',
            exchangeRate: 26000,
            exchangeRateBaseCurrency: 'VND',
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        const path = `/api/v1/quotations/${quotation.id}`;
        const manual = (name: string, serviceCategory: string, unit: string) => ({
          name,
          serviceCategory,
          dayNumber: 1,
          priceSource: 'ESTIMATE',
          quantity: 20,
          unit,
          sourceUnitPrice: 10,
          sourceCurrencyCode: 'USD',
          conversionRate: 1,
          baseCostUnitPrice: 10,
          unitPrice: 12,
          isApplied: true,
          optionIds: [],
        });
        type Line = { id: number; name: string; meals: string[] };
        const find = (body: { items: Line[] }, name: string) => body.items.find((i) => i.name === name)!;

        // Thêm suất ăn có bữa trưa + tối (gửi lộn thứ tự, trùng) → lưu chuẩn sáng → trưa → tối.
        const added = await as(request(app).post(`${path}/items`))
          .send({ ...manual('Set menu phố cổ', 'DINING', 'MEAL'), meals: ['D', 'L', 'D'] })
          .expect(201);
        const lunch = find(added.body, 'Set menu phố cổ');
        expect(lunch.meals).toEqual(['L', 'D']);

        // Sửa chỉ bữa → đổi; sửa giá không gửi bữa → giữ nguyên.
        const edited = await as(request(app).patch(`${path}/items/${lunch.id}`))
          .send({ meals: ['L'] })
          .expect(200);
        const editedLine = find(edited.body, 'Set menu phố cổ');
        expect(editedLine.meals).toEqual(['L']);
        const repriced = await as(request(app).patch(`${path}/items/${editedLine.id}`))
          .send({ unitPrice: 15 })
          .expect(200);
        expect(find(repriced.body, 'Set menu phố cổ').meals).toEqual(['L']);

        // Khách sạn chỉ nhận bữa sáng (ăn sáng gồm trong giá phòng).
        const hotel = await as(request(app).post(`${path}/items`))
          .send({ ...manual('Khách sạn phố cổ', 'ACCOMMODATION', 'ROOM'), meals: ['B', 'L'] })
          .expect(201);
        expect(find(hotel.body, 'Khách sạn phố cổ').meals).toEqual(['B']);

        // Có bữa mà không gắn ngày → lỗi nghiệp vụ; bữa không hợp lệ → 400.
        const { dayNumber: _day, ...noDay } = manual('Ăn tối tự do', 'DINING', 'MEAL');
        await as(request(app).post(`${path}/items`))
          .send({ ...noDay, meals: ['D'] })
          .expect(422);
        await as(request(app).patch(`${path}/items/${editedLine.id}`))
          .send({ meals: ['X'] })
          .expect(400);
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    }
  });
});
