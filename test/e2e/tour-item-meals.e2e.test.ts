import { sql } from 'kysely';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

/** UC-T03: bữa ăn (B/L/D) có cấu trúc cho dịch vụ trong ngày của tour mẫu. */
describe('E2E: tour item meals (UC-T03)', () => {
  let ctx: E2EContext;
  let token: string;
  const sfx = uniqueSuffix();
  const tours: number[] = [];
  const auth = (r: request.Test) => r.set('authorization', `Bearer ${token}`);
  const api = () => request(ctx.app);
  const item = (
    description: string,
    serviceCategory: string | null,
    extra: Record<string, unknown> = {},
  ) => ({
    description,
    serviceCategory,
    quantity: 2,
    unit: 'khách',
    ...extra,
  });
  const putDay = (tourId: number, day: number, items: unknown[]) =>
    auth(api().put(`/api/v1/tours/${tourId}/days/${day}`)).send({
      title: `Ngày ${day}`,
      description: null,
      items,
    });
  const itemsOf = async (tourId: number, day: number) =>
    (await auth(api().get(`/api/v1/tours/${tourId}`)).expect(200)).body.days.find(
      (d: { dayNumber: number }) => d.dayNumber === day,
    ).items as { id: number; description: string; meals: string[]; serviceCategory: string | null }[];

  beforeAll(async () => {
    ctx = createE2EContext();
    token = await login(ctx.app, 'SALE-01');
    const t = await auth(api().post('/api/v1/tours'))
      .send({ name: `T03 ${sfx}`, durationDays: 2, dayTitles: ['A', 'B'] })
      .expect(201);
    tours.push(t.body.id);
  });

  afterAll(async () => {
    const db = ctx?.database.db;
    if (db)
      for (const id of tours) {
        const days = await db.selectFrom('tourDay').select('id').where('tourId', '=', id).execute();
        if (days.length)
          await db
            .deleteFrom('tourItem')
            .where(
              'tourDayId',
              'in',
              days.map((d) => d.id),
            )
            .execute();
        await db.deleteFrom('tourDay').where('tourId', '=', id).execute();
        await db.deleteFrom('tour').where('id', '=', id).execute();
      }
    await ctx?.database.close();
  });

  it('saves meals for dining and breakfast for hotels, sorted and de-duplicated', async () => {
    await putDay(tours[0]!, 1, [
      item('Ăn trưa + tối', 'DINING', { meals: ['D', 'L', 'D'] }),
      item('Khách sạn có ăn sáng', 'ACCOMMODATION', { meals: ['B'] }),
      item('Vé tham quan', 'ATTRACTION'),
    ]).expect(200);
    const rows = await itemsOf(tours[0]!, 1);
    expect(rows.map((r) => r.meals)).toEqual([['L', 'D'], ['B'], []]);
  });

  it('rejects meals on the wrong kind of service or unknown codes', async () => {
    await putDay(tours[0]!, 2, [item('Vé', 'ATTRACTION', { meals: ['B'] })]).expect(400);
    await putDay(tours[0]!, 2, [item('KS', 'ACCOMMODATION', { meals: ['B', 'L'] })]).expect(400);
    await putDay(tours[0]!, 2, [item('Yêu cầu chưa phân loại', null, { meals: ['B'] })]).expect(400);
    await putDay(tours[0]!, 2, [item('Ăn', 'DINING', { meals: ['X'] })]).expect(400);
    expect(await itemsOf(tours[0]!, 2)).toEqual([]);
  });

  it('keeps the meals when omitted, replaces them when sent, clears them with []', async () => {
    const [dining, hotel] = await itemsOf(tours[0]!, 1);
    await putDay(tours[0]!, 1, [
      item('Ăn trưa + tối (sửa tên)', 'DINING', { id: dining!.id }),
      item('Khách sạn có ăn sáng', 'ACCOMMODATION', { id: hotel!.id, meals: [] }),
    ]).expect(200);
    expect((await itemsOf(tours[0]!, 1)).map((r) => r.meals)).toEqual([['L', 'D'], []]);
    await putDay(tours[0]!, 1, [
      item('Ăn trưa + tối (sửa tên)', 'DINING', { id: dining!.id, meals: ['B'] }),
    ]).expect(200);
    expect((await itemsOf(tours[0]!, 1))[0]!.meals).toEqual(['B']);
  });

  it('drops the meals that are no longer valid when the service type changes', async () => {
    const [dining] = await itemsOf(tours[0]!, 1);
    await putDay(tours[0]!, 1, [item('Giờ là yêu cầu khác', null, { id: dining!.id })]).expect(200);
    expect((await itemsOf(tours[0]!, 1))[0]).toMatchObject({ serviceCategory: null, meals: [] });
  });

  it('copies the meals when a tour is duplicated', async () => {
    await putDay(tours[0]!, 1, [
      item('Ăn sáng buffet', 'DINING', { meals: ['B'] }),
      item('KS', 'ACCOMMODATION', { meals: ['B'] }),
    ]).expect(200);
    const copy = await auth(api().post(`/api/v1/tours/${tours[0]}/duplicate`))
      .send({})
      .expect(201);
    tours.push(copy.body.id);
    expect((await itemsOf(copy.body.id, 1)).map((r) => r.meals)).toEqual([['B'], ['B']]);
  });

  it('is enforced by the database as well', async () => {
    const day = await ctx.database.db
      .selectFrom('tourDay')
      .select('id')
      .where('tourId', '=', tours[0]!)
      .executeTakeFirstOrThrow();
    await expect(
      sql`insert into bbk_travel.tour_item (tour_day_id, item_order, description, service_category, meals)
          values (${day.id}, 90, 'x', 'ATTRACTION', '{B}')`.execute(ctx.database.db),
    ).rejects.toThrow(/tour_item_meals_check/);
    await expect(
      sql`insert into bbk_travel.tour_item (tour_day_id, item_order, description, service_category, meals)
          values (${day.id}, 91, 'x', 'DINING', '{Z}')`.execute(ctx.database.db),
    ).rejects.toThrow(/tour_item_meals_check/);
  });
});
