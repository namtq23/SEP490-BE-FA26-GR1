import request from 'supertest';
import { afterAll, beforeAll, describe, it, expect } from 'vitest';
import { createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

// Kịch bản gốc khởi hành 2026-12-10. Khi ngày đó đã gần/qua, dời mọi mốc ngày để báo giá còn hạn.
const DAY_MS = 86_400_000;
const shiftDays = Math.max(
  0,
  Math.ceil((Date.now() + 9 * DAY_MS - Date.parse('2026-12-10T00:00:00Z')) / DAY_MS),
);
const d = (value: string) =>
  new Date(Date.parse(`${value.slice(0, 10)}T00:00:00Z`) + shiftDays * DAY_MS).toISOString().slice(0, 10) +
  value.slice(10);
describe('Group operations persisted workflow', () => {
  let ctx: E2EContext;
  let seller: string;
  let staff: string;
  let other: string;
  let transport: string;
  beforeAll(async () => {
    ctx = createE2EContext();
    seller = await login(ctx.app, 'SALE-01');
    staff = await login(ctx.app, 'NV-XV');
    other = await login(ctx.app, 'NV-LT');
    transport = await login(ctx.app, 'QL-XV');
  });
  afterAll(async () => {
    await ctx?.database.close();
  });
  it('persists visa and xe separately, protects guest data, locks stale updates and completes handover', async () => {
    const api = (token: string) => ({
      patch: (p: string, b: object) =>
        request(ctx.app)
          .patch('/api/v1' + p)
          .set('Authorization', 'Bearer ' + token)
          .send(b),
      delete: (p: string) =>
        request(ctx.app)
          .delete('/api/v1' + p)
          .set('Authorization', 'Bearer ' + token),
      post: (p: string, b: object) =>
        request(ctx.app)
          .post('/api/v1' + p)
          .set('Authorization', 'Bearer ' + token)
          .send(b),
      get: (p: string) =>
        request(ctx.app)
          .get('/api/v1' + p)
          .set('Authorization', 'Bearer ' + token),
    });
    const sale = api(seller),
      nv = api(staff),
      xe = api(transport),
      outside = api(other);
    const suffix = uniqueSuffix();
    const p = await sale.post('/partners', { code: 'GOP' + suffix, name: '[MẪU TEST] Partner' }).expect(201);
    const tour = await sale
      .post('/tours', { name: '[MẪU TEST] Visa + xe', durationDays: 2, dayTitles: ['Hà Nội', 'Hạ Long'] })
      .expect(201);
    const transportCatalog = (await sale.get('/catalog/market-segments').expect(200)).body;
    const transportSegment = (transportCatalog.data ?? transportCatalog)[0];
    let transportQuote = (
      await sale
        .post('/quotations', {
          quotationNumber: 'XE_' + suffix,
          tourId: tour.body.id,
          partnerAgentId: p.body.id,
          marketSegmentId: transportSegment.id,
          startDate: d('2026-12-10'),
          endDate: d('2026-12-11'),
          payingGuestCount: 1,
          focGuestCount: 0,
          currencyCode: 'USD',
          exchangeRateBaseCurrency: 'VND',
          exchangeRate: 26000,
          markupPercent: 20,
          validUntil: d('2026-12-01'),
        })
        .expect(201)
    ).body;
    const addLine = async (name: string, category: string, day: number, isApplied = true) => {
      transportQuote = (
        await sale
          .post(`/quotations/${transportQuote.id}/items`, {
            name,
            dayNumber: day,
            serviceCategory: category,
            priceSource: 'ESTIMATE',
            quantity: 1,
            unit: category === 'TRANSPORT' ? 'TRIP' : 'MEAL',
            occurrenceCount: day === 1 ? 2 : 1,
            sourceUnitPrice: 100,
            sourceCurrencyCode: 'USD',
            conversionRate: 1,
            baseCostUnitPrice: 100,
            unitPrice: 120,
            isApplied,
          })
          .expect(201)
      ).body;
      return transportQuote.items.find((i: { name: string }) => i.name === name).id;
    };
    await addLine('Xe ngày 1', 'TRANSPORT', 1);
    await addLine('Xe ngày 2', 'TRANSPORT', 2);
    await addLine('Xe bỏ khỏi tổng', 'TRANSPORT', 1, false);
    await addLine('Ăn trưa', 'DINING', 1);
    await sale.post(`/quotations/${transportQuote.id}/send`, {}).expect(200);
    transportQuote = (await sale.post(`/quotations/${transportQuote.id}/confirm`, {}).expect(200)).body;
    /** Đoàn chỉ sinh ra khi khách xác nhận báo giá (migration 0037): tìm đoàn theo báo giá. */
    const groupOf = async (quotationId: number) =>
      (await sale.get('/group-operations').expect(200)).body.find(
        (g: { quotationId: number }) => g.quotationId === quotationId,
      );
    const confirmedQuote = async (quotationNumber: string) => {
      const ownTour = await sale
        .post('/tours', { name: '[MẪU TEST] ' + quotationNumber, durationDays: 2, dayTitles: ['N1', 'N2'] })
        .expect(201);
      const q = (
        await sale
          .post('/quotations', {
            quotationNumber,
            tourId: ownTour.body.id,
            partnerAgentId: p.body.id,
            marketSegmentId: transportSegment.id,
            startDate: d('2026-12-10'),
            endDate: d('2026-12-11'),
            payingGuestCount: 1,
            currencyCode: 'USD',
            exchangeRateBaseCurrency: 'VND',
            exchangeRate: 26000,
            markupPercent: 20,
            validUntil: d('2026-12-01'),
          })
          .expect(201)
      ).body;
      await sale
        .post(`/quotations/${q.id}/items`, {
          name: '[MẪU TEST] Ăn trưa',
          dayNumber: 1,
          serviceCategory: 'DINING',
          priceSource: 'ESTIMATE',
          quantity: 1,
          unit: 'MEAL',
          sourceUnitPrice: 100,
          sourceCurrencyCode: 'USD',
          conversionRate: 1,
          baseCostUnitPrice: 100,
          unitPrice: 120,
        })
        .expect(201);
      await sale.post(`/quotations/${q.id}/send`, {}).expect(200);
      await sale.post(`/quotations/${q.id}/confirm`, {}).expect(200);
      return q;
    };
    const rate = await nv
      .post('/group-operations/visa-rates', {
        name: '[MẪU TEST] Visa',
        region: 'Demo',
        unitPrice: 30,
        currencyCode: 'USD',
        validFrom: '2026-01-01',
      })
      .expect(200);
    const pendingRate = await nv
      .post(`/internal-visa-rates/${rate.body.id}/review`, {
        action: 'SUBMIT',
        revision: rate.body.revision,
        note: 'Giá mẫu đề nghị duyệt',
      })
      .expect(200);
    await xe
      .post(`/internal-visa-rates/${rate.body.id}/review`, {
        action: 'APPROVE',
        revision: pendingRate.body.revision,
        note: 'Quản lý duyệt giá kiểm thử',
      })
      .expect(200);
    await outside
      .post('/group-operations/visa-rates', {
        name: 'Không được',
        region: 'Demo',
        unitPrice: 1,
        currencyCode: 'USD',
        validFrom: '2026-01-01',
      })
      .expect(403);
    const autoGroup = await groupOf(transportQuote.id);
    expect(autoGroup).toMatchObject({
      status: 'PREPARING',
      sellerId: expect.any(Number),
      guestCount: 0,
      hasFeedback: false,
    });
    const gid = autoGroup.id;
    let group = (await sale.get(`/group-operations/${gid}`).expect(200)).body;
    expect(group.statusHistory[0]).toMatchObject({ fromStatus: null, toStatus: 'PREPARING' });

    await sale
      .post(`/group-operations/${gid}/guests`, { fullName: 'SELLER KHONG NHAP HO SO', nationality: 'TW' })
      .expect(403);
    const fileBody = {
      name: 'partner.txt',
      contentBase64: Buffer.from('Danh sách partner gửi').toString('base64'),
    };
    const uploaded = await sale.post(`/group-operations/${gid}/documents`, fileBody).expect(200);
    await sale
      .post(`/group-operations/${gid}/documents`, {
        name: 'large-partner.txt',
        contentBase64: Buffer.alloc(1100000, 65).toString('base64'),
      })
      .expect(200);
    await nv.get(`/group-operations/${gid}/documents`).expect(403);
    const staffList = (await sale.get('/group-operations/staff').expect(200)).body;
    const staffId = staffList.find((s: { employeeCode: string }) => s.employeeCode === 'NV-XV').id;
    const xeId = staffList.find((s: { employeeCode: string }) => s.employeeCode === 'QL-XV').id;
    const details = {
      title: 'Visa demo',
      deadline: d('2026-12-01'),
      rateId: rate.body.id,
      guestIds: [],
      requirements: 'Hồ sơ giả',
    };
    group = (
      await sale
        // Không chọn người: phiếu mở cho cả bộ phận Xe–Visa.
        .post(`/group-operations/${gid}/requests`, { kind: 'VISA', details })
        .expect(200)
    ).body;
    const visaId = group.requests[0].id;
    expect(group.requests[0].details.rateId).toBeNull();
    const legacyDetails = { title: 'Xe lưu trữ', deadline: d('2026-12-01'), route: 'A → B' };
    await sale
      .post(`/group-operations/${gid}/requests`, {
        kind: 'TRANSPORT',
        assignedTo: xeId,
        details: legacyDetails,
      })
      .expect(422);
    await sale.get(`/group-operations/${gid}/transport-options`).expect(404);
    await xe.get(`/group-operations/${gid}`).expect(403);
    await sale.get('/visa-transport/requests').expect(403);
    await outside.get('/visa-transport/requests').expect(403);
    await nv.post(`/group-operations/${gid}/status`, { to: 'RUNNING' }).expect(403);
    expect(
      (await xe.get('/visa-transport/requests').expect(200)).body.some(
        (r: { groupId: number }) => r.groupId === gid,
      ),
    ).toBe(false);
    await outside.get(`/group-operations/${gid}`).expect(403);
    const act = async (token: string, input: object, expected = 200) => {
      const req = group.requests.find((r: { id: number }) => r.id === visaId);
      const res = await api(token)
        .post(`/group-operation-requests/${visaId}/actions`, {
          revision: req.revision,
          body: 'Căn cứ kiểm thử',
          ...input,
        })
        .expect(expected);
      if (expected === 200) group = (await sale.get(`/group-operations/${gid}`).expect(200)).body;
      return res;
    };
    expect(group.requests[0].assignedTo).toBeNull();
    await act(seller, { action: 'STATUS', status: 'SUBMITTED' });
    // Phiếu mở đã gửi: mọi nhân viên Xe–Visa thấy trong hàng đợi và xem được đoàn, người ngoài thì không.
    for (const token of [transport, staff])
      expect(
        (await api(token).get('/visa-transport/requests').expect(200)).body.some(
          (r: { id: number; assignedTo: number | null }) => r.id === visaId && r.assignedTo === null,
        ),
      ).toBe(true);
    await xe.get(`/group-operations/${gid}`).expect(200);
    await outside.get(`/group-operations/${gid}`).expect(403);
    // Chưa nhận việc thì chưa được thao tác khác ngoài trao đổi.
    await act(transport, { action: 'STATUS', status: 'NEEDS_INFO' }, 403);
    await act(seller, { action: 'STATUS', status: 'ACCEPTED' }, 403);
    await act(staff, { action: 'STATUS', status: 'ACCEPTED' });
    expect(group.requests.find((r: { id: number }) => r.id === visaId).assignedTo).toBe(staffId);
    // Người nhận sau báo đã có người nhận; phiếu không còn hiện với họ.
    await act(transport, { action: 'STATUS', status: 'ACCEPTED' }, 409);
    await xe.get(`/group-operations/${gid}`).expect(403);
    await xe.get(`/group-operations/${gid}/documents`).expect(403);
    const downloaded = await nv.get(`/group-operations/${gid}/documents/${uploaded.body.id}`).expect(200);
    expect(downloaded.body.contentBase64).toBe(fileBody.contentBase64);
    await sale.post(`/group-operations/${gid}/documents`, { ...fileBody, kind: 'RESULT' }).expect(403);
    group = (
      await nv
        .post(`/group-operations/${gid}/guests`, {
          fullName: 'KHACH GIA A',
          nationality: 'TW',
          needsVisa: true,
          documentNote: 'Chỉ dữ liệu giả',
        })
        .expect(200)
    ).body;
    const guestId = group.guests[0].id;
    const original = group.guests[0];
    const guestPath = `/group-operations/${gid}/guests/${guestId}`;
    const photoIds: number[] = [];
    for (const name of ['portrait-fixture.jpg', 'passport-fixture.jpg']) {
      const photo = await nv
        .post(`/group-operations/${gid}/documents`, {
          name,
          kind: 'SUPPLEMENT',
          contentBase64: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xd9]).toString('base64'),
        })
        .expect(200);
      photoIds.push(photo.body.id);
    }
    const edit = {
      fullName: 'KHACH GIA A DA SUA',
      nationality: 'CN',
      needsVisa: true,
      documentNote: 'Ghi chú giả đã sửa',
      profile: {
        surname: 'TEST',
        dateOfBirth: '1990-01-01',
        sex: 'F',
        birthPlace: 'Fixture city',
        passportNumber: `P${suffix.slice(-10)}`,
        passportType: 'Ordinary',
        passportIssuedOn: '2025-01-01',
        passportExpiresOn: '2035-01-01',
        passportIssuingAuthority: 'Fixture authority',
        registrationEmail: 'fixture@example.invalid',
        permanentAddress: 'Fixture address',
        visaEntryType: 'SINGLE',
        visaValidFrom: d('2026-12-01'),
        visaValidUntil: d('2026-12-31'),
        entryDate: d('2026-12-10'),
        exitDate: d('2026-12-11'),
        purposeOfEntry: 'Tourism',
        entryCheckpoint: 'Fixture entry',
        exitCheckpoint: 'Fixture exit',
        temporaryAddress: 'Fixture hotel',
        temporaryProvince: 'Fixture province',
        portraitDocumentId: photoIds[0],
        passportDocumentId: photoIds[1],
        verification: 'CHECKED',
      },
      previous: original,
    };
    group = (await nv.patch(guestPath, edit).expect(200)).body;
    expect(group.guests[0]).toMatchObject({
      fullName: edit.fullName,
      nationality: 'CN',
      documentNote: edit.documentNote,
      profile: edit.profile,
    });
    const separateGroup = await groupOf((await confirmedQuote('GOP2_' + suffix)).id);
    const separatePhoto = (
      await sale
        .post(`/group-operations/${separateGroup.id}/documents`, {
          name: 'separate-portrait.jpg',
          contentBase64: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xd9]).toString('base64'),
        })
        .expect(200)
    ).body;
    await nv
      .patch(guestPath, {
        ...edit,
        profile: { ...edit.profile, portraitDocumentId: separatePhoto.id },
        previous: group.guests[0],
      })
      .expect(422);
    await nv
      .patch(guestPath, {
        ...edit,
        profile: { ...edit.profile, exitDate: d('2026-11-01') },
        previous: group.guests[0],
      })
      .expect(400);
    await nv.patch(guestPath, edit).expect(409);
    await nv.patch(guestPath, { ...edit, fullName: ' ', previous: group.guests[0] }).expect(400);
    await sale.patch(guestPath, { ...edit, previous: group.guests[0] }).expect(403);
    const secondSeller = api(await login(ctx.app, 'SALE-02'));
    await secondSeller.patch(guestPath, { ...edit, previous: group.guests[0] }).expect(403);
    await secondSeller.delete(guestPath).expect(403);
    group = (
      await nv
        .post(`/group-operations/${gid}/guests`, {
          fullName: 'KHACH NHAP NHAM',
          nationality: 'TW',
          needsVisa: false,
        })
        .expect(200)
    ).body;
    const extra = group.guests.find((g: { id: number }) => g.id !== guestId);
    await nv.delete(`/group-operations/${gid}/guests/999999999`).expect(404);
    group = (await nv.delete(`/group-operations/${gid}/guests/${extra.id}`).expect(200)).body;
    expect(group.guests).toHaveLength(1);
    expect(group.guests[0].id).toBe(guestId);

    group = (await sale.get(`/group-operations/${gid}`).expect(200)).body;
    const rev = group.requests.find((r: { id: number }) => r.id === visaId).revision;
    const importBody = {
      revision: rev,
      guests: [
        {
          fullName: 'IMPORT GIA',
          nationality: 'TW',
          profile: {
            passportNumber: 'DEMOIMPORT01',
            surname: 'LI',
            givenNames: 'WEI',
            registrationEmail: 'demo@example.invalid',
            preferredLanguage: 'Tiếng Trung',
            arrivalFlight: 'DEMO-VN123',
            arrivalTime: d('2026-12-10 09:00'),
            roomPreference: 'Twin',
            roomingWith: 'DEMO guest',
            mealPreference: 'Ăn chay',
            foodAllergies: 'Đậu phộng',
            mobilityNeeds: 'Hỗ trợ cầu thang',
            careNotes: 'Thông tin do khách cung cấp',
            emergencyPhone: '+86000000000',
            tourNotes: 'DEMO tour',
          },
          images: {
            passport: {
              name: 'passport.jpg',
              contentBase64: Buffer.concat([Buffer.from([255, 216, 255]), Buffer.alloc(800000)]).toString(
                'base64',
              ),
            },
            portrait: {
              name: 'portrait.jpg',
              contentBase64: Buffer.from([255, 216, 255, 224, 255, 219]).toString('base64'),
            },
          },
        },
      ],
    };
    await sale.post(`/group-operations/${gid}/guests/import`, importBody).expect(403);
    await xe.post(`/group-operations/${gid}/guests/import`, importBody).expect(403);
    await nv
      .post(`/group-operations/${gid}/guests/import`, {
        ...importBody,
        guests: [...importBody.guests, ...importBody.guests],
      })
      .expect(422);
    expect((await nv.get(`/group-operations/${gid}`).expect(200)).body.guests).toHaveLength(1);
    const beforeDocs = (await nv.get(`/group-operations/${gid}/documents`).expect(200)).body.length;
    await nv
      .post(`/group-operations/${gid}/guests/import`, {
        ...importBody,
        guests: [
          ...importBody.guests,
          {
            fullName: 'ROLLBACK IMAGE',
            nationality: 'TW',
            profile: { portraitDocumentId: separatePhoto.id },
          },
        ],
      })
      .expect(422);
    expect((await nv.get(`/group-operations/${gid}/documents`).expect(200)).body).toHaveLength(beforeDocs);
    expect((await nv.get(`/group-operations/${gid}`).expect(200)).body.guests).toHaveLength(1);
    await nv.post(`/group-operations/${gid}/guests/import`, importBody).expect(200);
    const imported = (await nv.get(`/group-operations/${gid}`).expect(200)).body.guests.find(
      (g: { fullName: string }) => g.fullName === 'IMPORT GIA',
    );
    expect(imported.profile.passportDocumentId).toBeGreaterThan(0);
    expect(imported.profile).toMatchObject(importBody.guests[0]!.profile);
    expect(imported.profile.portraitDocumentId).not.toBe(imported.profile.passportDocumentId);
    expect(
      (await nv.get(`/group-operations/${gid}/documents/${imported.profile.passportDocumentId}`).expect(200))
        .body.contentBase64,
    ).toBe(importBody.guests[0]!.images.passport.contentBase64);
    await nv.post(`/group-operations/${gid}/guests/import`, importBody).expect(409);
    group = (await sale.get(`/group-operations/${gid}`).expect(200)).body;
    await act(seller, { action: 'CONFIRM' }, 422);
    await act(seller, { action: 'PREPARE', rateId: rate.body.id, guestIds: [guestId] }, 403);
    await act(staff, { action: 'PREPARE', rateId: rate.body.id, guestIds: [guestId] });
    expect(group.requests.find((r: { id: number }) => r.id === visaId).details.totalAmount).toBe(30);
    await act(staff, { action: 'PREPARE', rateId: null, guestIds: [] });
    expect(group.requests.find((r: { id: number }) => r.id === visaId).details.totalAmount).toBeUndefined();
    await act(seller, { action: 'CONFIRM' }, 422);
    await act(staff, { action: 'PREPARE', rateId: rate.body.id, guestIds: [guestId] });
    await nv
      .patch(guestPath, {
        ...edit,
        needsVisa: false,
        previous: group.guests.find((g: { id: number }) => g.id === guestId),
      })
      .expect(422);

    await act(staff, { action: 'STATUS', status: 'PROCESSING' }, 422);
    group = (
      await nv
        .patch(guestPath, {
          ...edit,
          profile: { ...edit.profile, registrationEmail: '' },
          previous: group.guests.find((g: { id: number }) => g.id === guestId),
        })
        .expect(200)
    ).body;
    await act(staff, { action: 'GUEST', guestId, status: 'READY' }, 422);
    group = (
      await nv
        .patch(guestPath, { ...edit, previous: group.guests.find((g: { id: number }) => g.id === guestId) })
        .expect(200)
    ).body;
    await act(seller, { action: 'CONFIRM' });
    await act(staff, { action: 'STATUS', status: 'PROCESSING' }, 422);
    await act(staff, { action: 'GUEST', guestId, status: 'READY' });
    await act(staff, { action: 'STATUS', status: 'PROCESSING' });
    // Nộp phiếu chuyển luôn khách đủ hồ sơ sang Đang xử lý, không bấm lại từng khách.
    expect(group.guests.find((g: { id: number }) => g.id === guestId).visaStatus).toBe('PROCESSING');
    await act(staff, { action: 'GUEST', guestId, status: 'PROCESSING' }, 422);
    await act(staff, { action: 'GUEST', guestId, status: 'RESULT_READY' });
    // Khách cần visa chưa được bàn giao visa → Seller chưa được cho đoàn chạy tour.
    const blocked = await sale.post(`/group-operations/${gid}/status`, { to: 'RUNNING' }).expect(422);
    expect(blocked.body.message).toMatch(/Chưa thể chạy tour/);
    await act(staff, { action: 'STATUS', status: 'COMPLETED' }, 422);
    await act(seller, { action: 'GUEST', guestId, status: 'DELIVERED' });
    await act(staff, { action: 'STATUS', status: 'COMPLETED' });
    expect(group.requests.find((r: { id: number }) => r.id === visaId).status).toBe('COMPLETED');
    expect(group.messages.length).toBeGreaterThan(5);
    const legacy = await ctx.database.db
      .insertInto('groupServiceRequest')
      .values({
        groupId: gid,
        assignedTo: xeId,
        kind: 'TRANSPORT',
        status: 'SUBMITTED',
        details: JSON.stringify(legacyDetails),
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await sale
      .post(`/group-operation-requests/${legacy.id}/actions`, {
        action: 'COMMENT',
        body: 'Không được sửa lịch sử',
      })
      .expect(422);
    await xe
      .post(`/group-operation-requests/${legacy.id}/actions`, {
        action: 'STATUS',
        status: 'ACCEPTED',
        revision: 1,
        body: 'Không được nhận phiếu cũ',
      })
      .expect(422);
    const archived = (await xe.get(`/group-operations/${gid}`).expect(200)).body;
    expect(archived.guests).toEqual([]);
    expect(archived.requests).toMatchObject([{ id: legacy.id, status: 'SUBMITTED', details: legacyDetails }]);
    const unchanged = (await sale.get(`/quotations/${transportQuote.id}`).expect(200)).body;
    expect(unchanged.totalAmount).toBe(transportQuote.totalAmount);
    expect(unchanged.items).toEqual(transportQuote.items);
    await nv
      .post('/group-operations/visa-rates', {
        name: '[MẪU TEST] Giá mới',
        region: 'Demo',
        unitPrice: 45,
        currencyCode: 'USD',
        validFrom: '2026-01-01',
      })
      .expect(200);
    expect(
      (await sale.get(`/group-operations/${gid}`).expect(200)).body.requests.find(
        (r: { id: number }) => r.id === visaId,
      ).details.totalAmount,
    ).toBe(30);
    const quote = await confirmedQuote('GOP_' + suffix);
    const lifecycle = await groupOf(quote.id);
    expect(lifecycle).toMatchObject({
      quotationId: quote.id,
      partnerAgentId: p.body.id,
      startDate: d('2026-12-10'),
      endDate: d('2026-12-11'),
      status: 'PREPARING',
      quotationNumber: 'GOP_' + suffix,
    });
    const lid = lifecycle.id;
    const quoteList = (await sale.get(`/quotations?search=GOP_${suffix}`).expect(200)).body.data;
    expect(quoteList[0]).toMatchObject({ groupId: lid, groupStatus: 'PREPARING' });

    // Báo giá đã xác nhận + gắn đoàn: không huỷ ở báo giá (huỷ ở đoàn).
    expect(
      (await sale.post(`/quotations/${quote.id}/cancel`, { reason: 'Thử huỷ' }).expect(422)).body.message,
    ).toMatch(/huỷ đoàn/);
    // Đoàn còn Chuẩn bị: vẫn lập phiên bản mới; khách xác nhận v2 thì đoàn chuyển sang gắn v2.
    const v2 = (await sale.post(`/quotations/${quote.id}/versions`, {}).expect(201)).body;
    await sale.post(`/quotations/${v2.id}/send`, {}).expect(200);
    await sale.post(`/quotations/${v2.id}/confirm`, {}).expect(200);
    expect(await groupOf(v2.id)).toMatchObject({ id: lifecycle.id, status: 'PREPARING' });
    expect(await groupOf(quote.id)).toBeUndefined();
    // Chọn lại v1 làm bản áp dụng → đoàn quay về v1; v2 không còn gắn đoàn nên được huỷ.
    await sale.post(`/quotations/${quote.id}/apply`, {}).expect(200);
    expect(await groupOf(quote.id)).toMatchObject({ id: lifecycle.id });
    await sale.post(`/quotations/${v2.id}/cancel`, { reason: 'Dùng lại v1' }).expect(200);
    const history = (await sale.get(`/group-operations/${lifecycle.id}`).expect(200)).body.statusHistory;
    expect(history.map((h: { reason: string }) => h.reason)).toEqual(
      expect.arrayContaining(['Đổi sang phiên bản áp dụng v2', 'Đổi sang phiên bản áp dụng v1']),
    );

    const otherSeller = api(await login(ctx.app, 'SALE-02'));
    await otherSeller.get(`/group-operations/${lid}`).expect(403);
    await otherSeller.post(`/group-operations/${lid}/status`, { to: 'RUNNING' }).expect(403);

    const move = (body: object, code = 200) =>
      sale.post(`/group-operations/${lid}/status`, body).expect(code);
    await move({ to: 'AWAITING_FEEDBACK' }, 422); // không nhảy bước
    expect((await move({ to: 'RUNNING' })).body.status).toBe('RUNNING');
    // Đoàn đã chạy → báo giá bị khoá: không lập phiên bản mới.
    await sale.post(`/quotations/${quote.id}/versions`, {}).expect(422);
    expect((await move({ to: 'AWAITING_FEEDBACK' })).body.status).toBe('AWAITING_FEEDBACK');
    await move({ to: 'DONE' }, 422); // chưa có feedback → phải ghi lý do
    const done = (await move({ to: 'DONE', reason: 'Khách không gửi phản hồi' })).body;
    expect(done).toMatchObject({ status: 'DONE', hasFeedback: false });
    expect(done.completedAt).toBeTruthy();
    expect(done.statusHistory[0]).toMatchObject({
      fromStatus: 'AWAITING_FEEDBACK',
      toStatus: 'DONE',
      reason: 'Khách không gửi phản hồi',
    });
    await move({ to: 'CANCELLED', reason: 'Huỷ sau hoàn tất' }, 422);
    await move({ to: 'AWAITING_FEEDBACK' }, 422); // mở lại phải có lý do
    expect((await move({ to: 'AWAITING_FEEDBACK', reason: 'Khách gửi phản hồi muộn' })).body.status).toBe(
      'AWAITING_FEEDBACK',
    );
    await move({ to: 'CANCELLED' }, 422); // huỷ phải có lý do
    const cancelled = (await move({ to: 'CANCELLED', reason: 'Đối tác huỷ đoàn' })).body;
    expect(cancelled).toMatchObject({ status: 'CANCELLED', cancelReason: 'Đối tác huỷ đoàn' });
    // Đoàn đã huỷ chỉ còn xem; báo giá vẫn giữ Đã xác nhận làm hồ sơ và được lập phiên bản mới.
    await sale
      .post(`/group-operations/${lid}/requests`, {
        kind: 'VISA',
        assignedTo: staffList[0].id,
        details: { title: 'Sau huỷ', deadline: d('2026-12-01') },
      })
      .expect(422);
    expect((await sale.get(`/quotations/${quote.id}`).expect(200)).body).toMatchObject({
      status: 'CONFIRMED',
      groupStatus: 'CANCELLED',
    });
    await sale.post(`/quotations/${quote.id}/versions`, {}).expect(201);
  });
});
