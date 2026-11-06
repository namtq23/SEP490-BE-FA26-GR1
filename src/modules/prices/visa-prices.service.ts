import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { pricesRepository } from './prices.repository.js';
import { validatePriceContext } from './attraction-price-context.js';
import { visaPricesRepository as repo } from './visa-prices.repository.js';
import type { BulkSaveVisaPricesInput, SaveVisaPriceInput } from './visa-prices.schemas.js';

export function createVisaPricesService(db: Executor, runInTx: TxRunner) {
  function requireVisaSupplier(supplier: { serviceCategory: string } | undefined) {
    if (!supplier) throw new NotFoundError('nhà cung cấp');
    if (supplier.serviceCategory !== 'VISA')
      throw new BusinessRuleError('Luồng giá visa chỉ dùng cho NCC visa.');
  }

  /** Một dòng giá; gọi trong transaction đã mở và NCC đã khóa/kiểm tra. */
  async function saveOne(trx: Executor, actorId: number, input: SaveVisaPriceInput) {
    const service = await repo.visaService(trx, input.visaServiceId);
    if (!service || service.supplierId !== input.supplierId)
      throw new BusinessRuleError('Dịch vụ visa không thuộc NCC này.');
    const old = input.previousPriceId
      ? await pricesRepository.findServicePrice(trx, input.previousPriceId)
      : undefined;
    const priceContractId =
      input.priceContractId === undefined ? (old?.priceContractId ?? null) : input.priceContractId;
    const seasonId = input.seasonId === undefined ? (old?.seasonId ?? null) : input.seasonId;
    await validatePriceContext(trx, { ...input, priceContractId, seasonId });
    // Quanh năm = một năm dương lịch; giá cũ giữ nguyên khoảng ngày thì được miễn.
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
        old.visaServiceId !== input.visaServiceId ||
        old.marketSegmentId != null ||
        old.contractAddendumId != null
      )
        throw new BusinessRuleError('Giá thay thế phải là giá visa áp mọi thị trường của đúng dịch vụ.');
      if (!old.isActive)
        throw new ConflictError('Giá đã được thay đổi hoặc ngừng dùng. Tải lại trước khi sửa.');
      if (old.currencyCode !== 'USD') throw new BusinessRuleError('Không đổi ngầm giá ngoại tệ sang USD.');
      await pricesRepository.updateServicePrice(trx, old.id, { isActive: false, updatedBy: actorId });
    }
    // Trigger kiểm chồng hiệu lực (gồm pricing_unit). Lỗi insert sẽ rollback cả thao tác ngừng dùng giá cũ.
    return pricesRepository.insertServicePrice(trx, {
      visaServiceId: input.visaServiceId,
      unitPrice: input.unitPrice,
      priceContractId,
      contractAddendumId: null,
      marketSegmentId: null,
      seasonId,
      currencyCode: 'USD',
      pricingUnit: input.pricingUnit,
      validFrom: input.validFrom,
      validTo: input.validTo,
      conditions: input.conditions || null,
      updatedBy: actorId,
      isActive: true,
    });
  }

  async function lockActiveSupplier(trx: Executor, supplierId: number) {
    const supplier = await repo.lockSupplier(trx, supplierId);
    requireVisaSupplier(supplier);
    if (supplier?.status !== 'ACTIVE') throw new BusinessRuleError('NCC đã ngừng hoạt động.');
  }

  return {
    async list(supplierId: number) {
      requireVisaSupplier(await repo.supplier(db, supplierId));
      return repo.list(db, supplierId);
    },
    save: (actorId: number, input: SaveVisaPriceInput) =>
      runInTx(actorId, async (trx) => {
        await lockActiveSupplier(trx, input.supplierId);
        return saveOne(trx, actorId, input);
      }),
    /** Nhập cả bảng một lần: tất cả hoặc không dòng nào; thông báo lỗi kèm số thứ tự dòng (từ 1). */
    saveMany: (actorId: number, input: BulkSaveVisaPricesInput) =>
      runInTx(actorId, async (trx) => {
        await lockActiveSupplier(trx, input.supplierId);
        const saved = [];
        for (const [index, item] of input.items.entries()) {
          try {
            saved.push(await saveOne(trx, actorId, { ...item, supplierId: input.supplierId }));
          } catch (err) {
            if (err instanceof Error) err.message = `Dòng ${index + 1}: ${err.message}`;
            throw err;
          }
        }
        return saved;
      }),
  };
}
