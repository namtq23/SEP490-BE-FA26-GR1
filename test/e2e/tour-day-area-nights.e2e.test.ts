import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

/** UC-T04: khu vực và số đêm nghỉ lại của từng ngày trong tour mẫu. */
describe('E2E: tour day area and nights (UC-T04)', () => {
  let ctx: E2EContext;
  let token: string;
  const sfx = uniqueSuffix();
  const area: number[] = [];
  const tours: number[] = [];
  const auth = (r: request.Test) => r.set('authorization', `Bearer ${token}`);
  const api = () => request(ctx.app);
  const putDay = (tourId: number, day: number, body: Record<string, unknown>) =>
    auth(api().put(`/api/v1/tours/${tourId}/days/${day}`)).send({
      title: `Ngày ${day}`,
      description: null,
      items: [],
      ...body,
    });
  const dayOf = async (tourId: number, day: number) =>
    (await auth(api().get(`/api/v1/tours/${tourId}`)).expect(200)).body.days.find(
      (d: { dayNumber: number }) => d.dayNumber === day,
    );

  beforeAll(async () => {
    ctx = createE2EContext();
    token = await login(ctx.app, 'SALE-01');
    const country = await ctx.database.db.selectFrom('country').select('id').executeTakeFirstOrThrow();
    for (const name of [`Hà Nội ${sfx}`, `Hạ Long ${sfx}`]) {
      const row = await ctx.database.db
        .insertInto('administrativeArea')
        .values({ countryId: country.id, code: `T04-${name}`.slice(0, 50), name, areaType: 'PROVINCE' })
        .returning('id')
        .executeTakeFirstOrThrow();
      area.push(row.id);
    }
    for (let i = 0; i < 2; i++) {
      const t = await auth(api().post('/api/v1/tours'))
        .send({ name: `T04 ${sfx} ${i}`, durationDays: 3, dayTitles: ['A', 'B', 'C'] })
        .expect(201);
      tours.push(t.body.id);
    }
  });

  afterAll(async () => {
    const db = ctx?.database.db;
    if (db) {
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
      if (area.length) await db.deleteFrom('administrativeArea').where('id', 'in', area).execute();
    }
    await ctx?.database.close();
  });

  it('new days start without an area and with 0 nights', async () => {
    expect(await dayOf(tours[0]!, 1)).toMatchObject({
      administrativeAreaId: null,
      areaName: null,
      nights: 0,
    });
  });

  it('saves an area and nights, returns the area name, and keeps them when omitted', async () => {
    await putDay(tours[0]!, 1, { administrativeAreaId: area[0], nights: 1 }).expect(200);
    expect(await dayOf(tours[0]!, 1)).toMatchObject({
      administrativeAreaId: area[0],
      areaName: `Hà Nội ${sfx}`,
      nights: 1,
    });
    // Sửa tiêu đề mà không gửi khu vực / số đêm: giữ nguyên.
    await putDay(tours[0]!, 1, { title: 'Đổi tên' }).expect(200);
    expect(await dayOf(tours[0]!, 1)).toMatchObject({
      title: 'Đổi tên',
      administrativeAreaId: area[0],
      nights: 1,
    });
    // null = xoá khu vực; 0 = không nghỉ đêm.
    await putDay(tours[0]!, 1, { administrativeAreaId: null, nights: 0 }).expect(200);
    expect(await dayOf(tours[0]!, 1)).toMatchObject({
      administrativeAreaId: null,
      areaName: null,
      nights: 0,
    });
  });

  it('rejects an unknown area and an out-of-range number of nights', async () => {
    const bad = await putDay(tours[0]!, 2, { administrativeAreaId: 999999999 });
    expect(bad.status).toBe(422);
    await putDay(tours[0]!, 2, { nights: 61 }).expect(400);
    await putDay(tours[0]!, 2, { nights: -1 }).expect(400);
    await putDay(tours[0]!, 2, { nights: 1.5 }).expect(400);
    expect(await dayOf(tours[0]!, 2)).toMatchObject({ administrativeAreaId: null, nights: 0 });
  });

  it('moves the area and nights together with the day content when days are reordered', async () => {
    await putDay(tours[0]!, 1, { title: 'Một', administrativeAreaId: area[0], nights: 1 }).expect(200);
    await putDay(tours[0]!, 2, { title: 'Hai', administrativeAreaId: area[1], nights: 2 }).expect(200);
    await putDay(tours[0]!, 3, { title: 'Ba', administrativeAreaId: null, nights: 0 }).expect(200);
    await auth(api().put(`/api/v1/tours/${tours[0]}/days/order`))
      .send({ order: [2, 1, 3] })
      .expect(200);
    expect(await dayOf(tours[0]!, 1)).toMatchObject({
      title: 'Hai',
      administrativeAreaId: area[1],
      nights: 2,
    });
    expect(await dayOf(tours[0]!, 2)).toMatchObject({
      title: 'Một',
      administrativeAreaId: area[0],
      nights: 1,
    });
    expect(await dayOf(tours[0]!, 3)).toMatchObject({ title: 'Ba', administrativeAreaId: null, nights: 0 });
  });

  it('copies the area and nights when a tour is duplicated', async () => {
    const copy = await auth(api().post(`/api/v1/tours/${tours[0]}/duplicate`))
      .send({})
      .expect(201);
    tours.push(copy.body.id);
    expect(await dayOf(copy.body.id, 1)).toMatchObject({
      administrativeAreaId: area[1],
      areaName: `Hạ Long ${sfx}`,
      nights: 2,
    });
    expect(await dayOf(copy.body.id, 2)).toMatchObject({ administrativeAreaId: area[0], nights: 1 });
  });
});
