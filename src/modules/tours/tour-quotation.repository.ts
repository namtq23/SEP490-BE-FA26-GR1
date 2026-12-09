import type { Executor } from '../../db/database.js';
/** Các cột liên kết NCC của một dịch vụ tour dùng để khớp giá. */
export interface PricedItem {
  serviceCategory: string | null;
  roomTypeId: number | null;
  menuPackageId: number | null;
  ticketTypeId: number | null;
  vehicleRouteId: number | null;
  vehicleTypeId: number | null;
  visaServiceId: number | null;
}
export const tourQuotationRepository = {
  /**
   * Tối đa 2 giá còn hiệu lực khớp tài nguyên NCC của dịch vụ (đủ để phân biệt 0 / 1 / nhiều).
   * Dịch vụ chưa liên kết NCC → [].
   */
  async eligiblePrices(db: Executor, item: PricedItem, date: string, segmentId: number) {
    const keys = ['roomTypeId', 'menuPackageId', 'ticketTypeId', 'vehicleRouteId', 'visaServiceId'] as const;
    if (!keys.some((key) => item[key] !== null) || !item.serviceCategory) return [];
    let query = db
      .selectFrom('vPriceRepository')
      .selectAll()
      .where('serviceCategory', '=', item.serviceCategory)
      .where('validFrom', '<=', date)
      .where('validTo', '>=', date)
      .where((eb) => eb.or([eb('marketSegmentId', '=', segmentId), eb('marketSegmentId', 'is', null)]));
    for (const key of keys) if (item[key] !== null) query = query.where(key, '=', item[key]);
    if (item.serviceCategory === 'TRANSPORT')
      query =
        item.vehicleTypeId === null
          ? query.where('vehicleTypeId', 'is', null)
          : query.where('vehicleTypeId', '=', item.vehicleTypeId);
    if (item.serviceCategory === 'ATTRACTION')
      query = query.where('marketSegmentId', 'is', null).where('contractAddendumId', 'is', null);
    return query.limit(2).execute();
  },
  async matchPrice(db: Executor, item: PricedItem, date: string, segmentId: number) {
    const rows = await tourQuotationRepository.eligiblePrices(db, item, date, segmentId);
    // Multiple eligible prices require an explicit Seller choice; never guess a rate.
    return rows.length === 1 ? rows[0] : undefined;
  },
  /** Giá xe cùng tuyến (mọi loại xe) còn hiệu lực ngày + phân khúc, kèm số chỗ — để gợi ý loại xe đủ chỗ. */
  async vehicleChoices(db: Executor, routeId: number, date: string, segmentId: number) {
    return db
      .selectFrom('vPriceRepository as sp')
      .innerJoin('vehicleType as vt', 'vt.id', 'sp.vehicleTypeId')
      .select(['vt.seatCapacity as seats'])
      .where('sp.vehicleRouteId', '=', routeId)
      .where('sp.validFrom', '<=', date)
      .where('sp.validTo', '>=', date)
      .where((eb) => eb.or([eb('sp.marketSegmentId', '=', segmentId), eb('sp.marketSegmentId', 'is', null)]))
      .orderBy('vt.seatCapacity')
      .execute();
  },
  partner: (db: Executor, id: number) =>
    db.selectFrom('partnerAgent').select('id').where('id', '=', id).executeTakeFirst(),
  segment: (db: Executor, id: number) =>
    db
      .selectFrom('marketSegment')
      .select('id')
      .where('id', '=', id)
      .where('disabled', '=', false)
      .executeTakeFirst(),
  price: (db: Executor, id: number, date: string, segmentId: number, category: string) =>
    db
      .selectFrom('vPriceRepository')
      .selectAll()
      .where('id', '=', id)
      .where('serviceCategory', '=', category)
      .where('validFrom', '<=', date)
      .where('validTo', '>=', date)
      .where((eb) => eb.or([eb('marketSegmentId', '=', segmentId), eb('marketSegmentId', 'is', null)]))
      .executeTakeFirst(),
  /** UC-D09: bỏ dòng visa cũ khỏi chương trình riêng của báo giá mới tạo từ tour. */
  async dropItems(db: Executor, itemIds: number[]) {
    if (itemIds.length) await db.deleteFrom('tourItem').where('id', 'in', itemIds).execute();
  },
  async setGroupCode(db: Executor, groupId: number, templateId: number, suffix: string) {
    await db
      .updateTable('tour')
      .set({ code: `QG-${templateId}-${suffix}` })
      .where('id', '=', groupId)
      .execute();
  },
  async linkPrice(
    db: Executor,
    itemId: number,
    price: {
      id: number | null;
      roomTypeId: number | null;
      vehicleRouteId: number | null;
      vehicleTypeId: number | null;
      visaServiceId: number | null;
      menuPackageId: number | null;
      ticketTypeId: number | null;
    },
  ) {
    await db
      .updateTable('tourItem')
      .set({
        servicePriceId: price.id,
        roomTypeId: price.roomTypeId,
        vehicleRouteId: price.vehicleRouteId,
        vehicleTypeId: price.vehicleTypeId,
        visaServiceId: price.visaServiceId,
        menuPackageId: price.menuPackageId,
        ticketTypeId: price.ticketTypeId,
      })
      .where('id', '=', itemId)
      .execute();
  },
  flight: (db: Executor, quotationId: number, content: string) =>
    db
      .insertInto('quotationTerm')
      .values({
        quotationId,
        itemOrder: 1,
        termType: 'GENERAL',
        languageCode: 'vi',
        content: `Lịch bay: ${content}`,
      })
      .execute(),
  async forTemplate(db: Executor, actorId: number, templateId: number) {
    return db
      .selectFrom('quotation as q')
      .innerJoin('tour as t', 't.id', 'q.tourId')
      // Báo giá của mã khách người xem đang phụ trách (specs/truong-bp-sale), không theo người tạo.
      .innerJoin('partnerAgent as pa', 'pa.id', 'q.partnerAgentId')
      .select(['q.id', 'q.quotationNumber', 'q.versionNumber', 'q.status', 'q.startDate', 'q.createdAt'])
      .where('pa.ownerUserId', '=', actorId)
      .where('q.deletedAt', 'is', null)
      .where('t.code', 'like', `QG-${templateId}-%`)
      .orderBy('q.id', 'desc')
      .execute();
  },
};
