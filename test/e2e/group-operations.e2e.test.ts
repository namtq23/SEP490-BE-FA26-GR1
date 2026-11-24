import request from 'supertest';
import { afterAll, beforeAll, describe, it, expect } from 'vitest';
import { createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';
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
          startDate: '2026-12-10',
          endDate: '2026-12-11',
          payingGuestCount: 1,
          focGuestCount: 0,
          currencyCode: 'USD',
          exchangeRateBaseCurrency: 'VND',
          exchangeRate: 26000,
          markupPercent: 20,
          validUntil: '2026-12-01',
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
    const transportId1 = await addLine('Xe ngày 1', 'TRANSPORT', 1);
    const transportId2 = await addLine('Xe ngày 2', 'TRANSPORT', 2);
    const excludedId = await addLine('Xe bỏ khỏi tổng', 'TRANSPORT', 1, false);
    const diningId = await addLine('Ăn trưa', 'DINING', 1);
    await sale.post(`/quotations/${transportQuote.id}/send`, {}).expect(200);
    transportQuote = (await sale.post(`/quotations/${transportQuote.id}/confirm`, {}).expect(200)).body;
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
    let group = (
      await sale
        .post('/group-operations', {
          name: 'Kiểm thử',
          tourId: tour.body.id,
          quotationId: transportQuote.id,
          partnerAgentId: p.body.id,
          startDate: '2026-12-10',
          endDate: '2026-12-11',
          isDemo: true,
        })
        .expect(200)
    ).body;
    expect(group.name).toContain('[MẪU DEMO]');
    const gid = group.id;

    await sale
      .post(`/group-operations/${gid}/guests`, { fullName: 'Seller không nhập hồ sơ', nationality: 'TW' })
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
      deadline: '2026-12-01',
      rateId: rate.body.id,
      guestIds: [],
      requirements: 'Hồ sơ giả',
    };
    group = (
      await sale
        .post(`/group-operations/${gid}/requests`, { kind: 'VISA', assignedTo: staffId, details })
        .expect(200)
    ).body;
    const visaId = group.requests[0].id;
    expect(group.requests[0].details.rateId).toBeNull();
    group = (
      await sale
        .post(`/group-operations/${gid}/requests`, {
          kind: 'TRANSPORT',
          assignedTo: xeId,
          details: {
            title: 'Xe demo',
            deadline: '2026-12-01',
            route: 'Hà Nội - Hạ Long',
            vehicle: '29 chỗ',
            passengerCount: 20,
            guestIds: [],
            transportAssignments: [
              {
                quotationItemId: transportId1,
                pickupTime: '08:00',
                pickupPoint: 'Sân bay',
                dropoffPoint: 'Khách sạn',
                note: 'Hành lý',
              },
              {
                quotationItemId: transportId2,
                pickupTime: '09:00',
                pickupPoint: 'Khách sạn',
                dropoffPoint: 'Sân bay',
                note: '',
              },
            ],
          },
        })
        .expect(200)
    ).body;
    const source = (await sale.get(`/group-operations/${gid}/transport-options`).expect(200)).body;
    expect(source.lines.map((l: { quotationItemId: number }) => l.quotationItemId)).toEqual([
      transportId1,
      transportId2,
    ]);
    expect(source.lines[0].serviceDate).toBe('2026-12-10');
    expect(source.lines[0].occurrenceCount).toBe(2);
    expect(source.lines.every((l: object) => !('unitPrice' in l) && !('costUnitPrice' in l))).toBe(true);
    const captured = group.requests.find((r: { kind: string }) => r.kind === 'TRANSPORT');
    expect(captured.details.passengerCount).toBe(1);
    expect(captured.details.transportLines).toHaveLength(2);
    expect(captured.details.transportSource.quotationId).toBe(transportQuote.id);
    expect(captured.details.transportLines[0]).toMatchObject({
      quantity: 1,
      occurrenceCount: 2,
      pickupTime: '08:00',
    });
    await nv.get(`/group-operations/${gid}/transport-options`).expect(403);
    for (const invalid of [diningId, excludedId, 999999999])
      await sale
        .post(`/group-operation-requests/${captured.id}/actions`, {
          action: 'AMEND',
          revision: captured.revision,
          body: 'Dòng sai',
          details: {
            ...captured.details,
            transportAssignments: [
              { quotationItemId: invalid, pickupTime: '08:00', pickupPoint: 'A', dropoffPoint: 'B' },
            ],
          },
        })
        .expect(422);
    await sale
      .post(`/group-operation-requests/${captured.id}/actions`, {
        action: 'AMEND',
        revision: captured.revision,
        body: 'Trùng dòng',
        details: {
          ...captured.details,
          transportAssignments: [
            captured.details.transportAssignments[0],
            captured.details.transportAssignments[0],
          ],
        },
      })
      .expect(422);
    await xe.get(`/group-operations/${gid}`).expect(403);
    await sale.get('/visa-transport/requests').expect(403);
    await outside.get('/visa-transport/requests').expect(403);
    await nv.post('/customer-groups', { name: 'Không phải seller', quotationId: 1 }).expect(403);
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
    await act(seller, { action: 'STATUS', status: 'SUBMITTED' });
    await act(seller, { action: 'STATUS', status: 'ACCEPTED' }, 403);
    await act(staff, { action: 'STATUS', status: 'ACCEPTED' });
    await xe.get(`/group-operations/${gid}/documents`).expect(403);
    const downloaded = await nv.get(`/group-operations/${gid}/documents/${uploaded.body.id}`).expect(200);
    expect(downloaded.body.contentBase64).toBe(fileBody.contentBase64);
    await sale.post(`/group-operations/${gid}/documents`, { ...fileBody, kind: 'RESULT' }).expect(403);
    group = (
      await nv
        .post(`/group-operations/${gid}/guests`, {
          fullName: 'KHÁCH GIẢ A',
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
      fullName: 'KHÁCH GIẢ A đã sửa',
      nationality: 'CN',
      needsVisa: true,
      documentNote: 'Ghi chú giả đã sửa',
      profile: {
        surname: 'TEST',
        dateOfBirth: '1990-01-01',
        sex: 'F',
        birthPlace: 'Fixture city',
        passportNumber: `FIXTURE-${suffix}`,
        passportType: 'Ordinary',
        passportIssuedOn: '2025-01-01',
        passportExpiresOn: '2035-01-01',
        passportIssuingAuthority: 'Fixture authority',
        registrationEmail: 'fixture@example.invalid',
        permanentAddress: 'Fixture address',
        visaEntryType: 'SINGLE',
        visaValidFrom: '2026-12-01',
        visaValidUntil: '2026-12-31',
        entryDate: '2026-12-10',
        exitDate: '2026-12-11',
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
    });
    await nv.patch(guestPath, edit).expect(409);
    await nv.patch(guestPath, { ...edit, fullName: ' ', previous: group.guests[0] }).expect(400);
    await sale.patch(guestPath, { ...edit, previous: group.guests[0] }).expect(403);
    const secondSeller = api(await login(ctx.app, 'SALE-02'));
    await secondSeller.patch(guestPath, { ...edit, previous: group.guests[0] }).expect(403);
    await secondSeller.delete(guestPath).expect(403);
    group = (
      await nv
        .post(`/group-operations/${gid}/guests`, {
          fullName: 'Khách nhập nhầm',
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
      guests: [{ fullName: 'Import giả', nationality: 'TW', profile: { passportNumber: 'DEMO-IMPORT-01' } }],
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
    await nv.post(`/group-operations/${gid}/guests/import`, importBody).expect(200);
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
    await act(seller, { action: 'CONFIRM' });
    await act(staff, { action: 'STATUS', status: 'PROCESSING' }, 422);
    await act(staff, { action: 'GUEST', guestId, status: 'READY' });
    await act(staff, { action: 'STATUS', status: 'PROCESSING' });
    await act(staff, { action: 'GUEST', guestId, status: 'PROCESSING' });
    await act(staff, { action: 'GUEST', guestId, status: 'RESULT_READY' });
    await act(staff, { action: 'STATUS', status: 'COMPLETED' }, 422);
    await act(seller, { action: 'GUEST', guestId, status: 'DELIVERED' });
    await act(staff, { action: 'STATUS', status: 'COMPLETED' });
    expect(group.requests.find((r: { id: number }) => r.id === visaId).status).toBe('COMPLETED');
    expect(group.messages.length).toBeGreaterThan(5);
    const xeRequest = group.requests.find((r: { kind: string }) => r.kind === 'TRANSPORT');
    await api(seller)
      .post(`/group-operation-requests/${xeRequest.id}/actions`, {
        action: 'STATUS',
        status: 'SUBMITTED',
        revision: xeRequest.revision,
        body: 'Gửi xe',
      })
      .expect(200);
    const stale = await api(transport)
      .post(`/group-operation-requests/${xeRequest.id}/actions`, {
        action: 'STATUS',
        status: 'ACCEPTED',
        revision: xeRequest.revision,
        body: 'Bản cũ',
      })
      .expect(409);
    expect(stale.body.message).toContain('thay đổi');
    expect((await xe.get(`/group-operations/${gid}`).expect(200)).body.guests).toEqual([]);
    expect((await xe.get(`/group-operations/${gid}`).expect(200)).body.requests).toHaveLength(1);
    expect(
      (await xe.get('/visa-transport/requests').expect(200)).body.some(
        (r: { groupId: number }) => r.groupId === gid,
      ),
    ).toBe(true);
    group = (await sale.get(`/group-operations/${gid}`).expect(200)).body;
    const xeAction = async (token: string, input: object) => {
      const current = group.requests.find((r: { id: number }) => r.id === xeRequest.id);
      await api(token)
        .post(`/group-operation-requests/${xeRequest.id}/actions`, {
          revision: current.revision,
          body: 'Kiểm thử đổi yêu cầu',
          ...input,
        })
        .expect(200);
      group = (await sale.get(`/group-operations/${gid}`).expect(200)).body;
    };
    await xeAction(transport, { action: 'STATUS', status: 'ACCEPTED' });
    await xeAction(seller, { action: 'CONFIRM' });
    await xeAction(seller, {
      action: 'AMEND',
      details: {
        ...xeRequest.details,
        vehicle: 'Không được lấy thông tin giả',
        passengerCount: 25,
        transportAssignments: xeRequest.details.transportAssignments.map(
          (a: { quotationItemId: number }) => ({ ...a, pickupTime: '10:00' }),
        ),
      },
    });
    const amended = group.requests.find((r: { id: number }) => r.id === xeRequest.id);
    expect(amended).toMatchObject({ status: 'NEEDS_INFO', customerConfirmed: false });
    expect(amended.details.passengerCount).toBe(1);
    expect(amended.details.transportLines[0].pickupTime).toBe('10:00');
    const unchanged = (await sale.get(`/quotations/${transportQuote.id}`).expect(200)).body;
    expect(unchanged.totalAmount).toBe(transportQuote.totalAmount);
    expect(unchanged.items).toEqual(transportQuote.items);
    expect(group.messages.some((m: { eventType: string }) => m.eventType === 'CHANGE_DETAILS')).toBe(true);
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
    const catalog = (await sale.get('/catalog/market-segments').expect(200)).body;
    const segment = (catalog.data ?? catalog)[0];
    const secondTour = await sale
      .post('/tours', {
        name: '[MẪU TEST] Chương trình kiểm tra tạo đoàn',
        durationDays: 2,
        dayTitles: ['Ngày 1', 'Ngày 2'],
      })
      .expect(201);
    const quote = (
      await sale
        .post('/quotations', {
          quotationNumber: 'GOP_' + suffix,
          tourId: secondTour.body.id,
          partnerAgentId: p.body.id,
          marketSegmentId: segment.id,
          startDate: '2026-12-10',
          endDate: '2026-12-11',
          payingGuestCount: 1,
          currencyCode: 'USD',
          exchangeRateBaseCurrency: 'VND',
          exchangeRate: 26000,
          markupPercent: 20,
          validUntil: '2026-12-01',
        })
        .expect(201)
    ).body;
    await sale
      .post('/customer-groups', { name: 'Chưa chốt', quotationId: quote.id, isDemo: true })
      .expect(422);
    await sale
      .post(`/quotations/${quote.id}/items`, {
        name: '[MẪU TEST] Gói tour không visa',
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
    await sale.post(`/quotations/${quote.id}/send`, {}).expect(200);
    await sale.post(`/quotations/${quote.id}/confirm`, {}).expect(200);
    const linked = await sale
      .post('/customer-groups', { name: 'Đoàn gắn báo giá', quotationId: quote.id, isDemo: true })
      .expect(200);
    expect(linked.body).toMatchObject({
      quotationId: quote.id,
      partnerAgentId: p.body.id,
      startDate: '2026-12-10',
      endDate: '2026-12-11',
    });
    expect(linked.body.quotationNumber).toBe('GOP_' + suffix);
    const otherSeller = api(await login(ctx.app, 'SALE-02'));
    await otherSeller
      .post('/customer-groups', { name: 'Không phải chủ báo giá', quotationId: quote.id })
      .expect(422);
  });
});
