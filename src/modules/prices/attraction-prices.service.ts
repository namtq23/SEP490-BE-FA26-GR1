import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { attractionPricesRepository as repo } from './attraction-prices.repository.js';
import { pricesRepository } from './prices.repository.js';
import type { SaveAttractionPriceInput } from './attraction-prices.schemas.js';
import { validateAttractionContext } from './attraction-price-context.js';

export function createAttractionPricesService(db: Executor, runInTx: TxRunner) {
  function requireAttraction(supplier: { serviceCategory: string } | undefined) {
    if (!supplier) throw new NotFoundError('nhà cung cấp');
    if (supplier.serviceCategory !== 'ATTRACTION')
      throw new BusinessRuleError('Luồng giá vé chỉ dùng cho NCC cảnh điểm.');
  }
  return {
    async list(supplierId: number) {
      requireAttraction(await repo.supplier(db, supplierId));
      return repo.list(db, supplierId);
    },
    save: (actorId: number, input: SaveAttractionPriceInput) =>
      runInTx(actorId, async (trx) => {
        const supplier = await repo.lockSupplier(trx, input.supplierId);
        requireAttraction(supplier);
        if (supplier?.status !== 'ACTIVE') throw new BusinessRuleError('NCC đã ngừng hoạt động.');
        const ticket = await repo.ticket(trx, input.ticketTypeId);
        if (!ticket || ticket.supplierId !== input.supplierId)
          throw new BusinessRuleError('Loại vé không thuộc NCC này.');
        const old = input.previousPriceId
          ? await pricesRepository.findServicePrice(trx, input.previousPriceId)
          : undefined;
        const priceContractId =
          input.priceContractId === undefined ? (old?.priceContractId ?? null) : input.priceContractId;
        const seasonId = input.seasonId === undefined ? (old?.seasonId ?? null) : input.seasonId;
        await validateAttractionContext(trx, { ...input, priceContractId, seasonId });
        // Explicit all-year mode uses a calendar year. Older clients/rows may retain their saved interval.
        if (
          input.seasonId === null &&
          (input.validFrom.slice(0, 4) !== input.validTo.slice(0, 4) ||
            !input.validFrom.endsWith('-01-01') ||
            !input.validTo.endsWith('-12-31')) &&
          !(old?.seasonId == null && old?.validFrom === input.validFrom && old?.validTo === input.validTo)
        )
          throw new BusinessRuleError('Quanh năm có hiệu lực từ 01/01 đến 31/12 của năm đã chọn.');
        if (input.previousPriceId) {
          if (
            !old ||
            old.ticketTypeId !== input.ticketTypeId ||
            old.marketSegmentId != null ||
            old.contractAddendumId != null
          )
            throw new BusinessRuleError('Giá thay thế phải là giá vé áp mọi thị trường của đúng loại vé.');
          if (!old.isActive)
            throw new ConflictError('Giá đã được thay đổi hoặc ngừng dùng. Tải lại trước khi sửa.');
          if (old.currencyCode !== 'VND')
            throw new BusinessRuleError('Không đổi ngầm giá ngoại tệ sang VND.');
          await pricesRepository.updateServicePrice(trx, old.id, { isActive: false, updatedBy: actorId });
        }
        // Trigger kiểm chồng hiệu lực. Lỗi insert sẽ rollback cả thao tác ngừng dùng giá cũ.
        return pricesRepository.insertServicePrice(trx, {
          ticketTypeId: input.ticketTypeId,
          unitPrice: input.unitPrice,
          priceContractId,
          contractAddendumId: null,
          marketSegmentId: null,
          seasonId,
          currencyCode: 'VND',
          pricingUnit: 'PERSON',
          validFrom: input.validFrom,
          validTo: input.validTo,
          conditions: input.conditions || null,
          focPaidQuantity: input.focPaidQuantity ?? null,
          focFreeQuantity: input.focFreeQuantity ?? null,
          updatedBy: actorId,
          isActive: true,
        });
      }),
  };
}
