import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
import { compact } from '../../shared/object.js';
import type { PricesRepository } from '../prices/prices.repository.js';
import { assertQuotationManager } from './quotation-access.js';
import { loadQuotationDetail, requireEditableQuotation, type QuotationRepos } from './quotation-detail.js';
import { resolveItemPricing, type PriceRef } from './quotation-pricing.js';
import type { CreateItemBody, CreateOptionBody, UpdateItemBody } from './quotation-items.schemas.js';
import { quotationItineraryRepository } from './quotation-itinerary.repository.js';
import { repriceQuotation } from './quotation-repricing.js';
import { isVisa, rejectVisa } from '../tours/visa-policy.js';

export interface QuotationItemsServiceDeps extends QuotationRepos {
  db: Executor;
  runInTx: TxRunner;
  prices: Pick<PricesRepository, 'findServicePrice'>;
}

const PRICE_FIELDS = [
  'servicePriceId',
  'sourceUnitPrice',
  'sourceCurrencyCode',
  'conversionRate',
  'baseCostUnitPrice',
] as const;

type Mode = 'AUTO' | 'MANUAL';

/**
 * Giá vốn sau quy tắc do engine tính. Nhận `costUnitPrice` từ client dễ cộng quy tắc hai lần (client gửi
 * lại số đã gồm phụ thu), nên từ chối và yêu cầu dùng giá vốn gốc `baseCostUnitPrice`.
 */
function rejectCostUnitPrice(value: number | undefined) {
  if (value !== undefined)
    throw new BusinessRuleError('Dùng baseCostUnitPrice; giá vốn sau quy tắc do hệ thống tính', [
      { location: 'body', path: 'costUnitPrice', message: 'Dùng baseCostUnitPrice' },
    ]);
}
/**
 * Chế độ giá bán / FOC (SPEC endpoints §1): gửi giá bán thì dòng thành MANUAL, gửi FOC hoặc số
 * lượng tính vốn thì FOC thành MANUAL; gửi rõ `salePriceMode`/`focMode` thì theo đó.
 */
function modesOf(b: {
  salePriceMode?: Mode;
  focMode?: Mode;
  unitPrice?: number;
  supplierFocQuantity?: number;
  costQuantity?: number;
}): { salePriceMode: Mode; focMode: Mode } {
  return {
    salePriceMode: b.salePriceMode ?? (b.unitPrice !== undefined ? 'MANUAL' : 'AUTO'),
    focMode:
      b.focMode ?? (b.supplierFocQuantity !== undefined || b.costQuantity !== undefined ? 'MANUAL' : 'AUTO'),
  };
}

/**
 * Dòng, phương án, bậc số khách, điều khoản của báo giá. Mọi thao tác trả về chi tiết báo giá
 * (tổng đã được trigger tính lại). Bản đã gửi bị DB khoá; service báo lỗi sớm cho dễ hiểu.
 */
export function createQuotationItemsService(deps: QuotationItemsServiceDeps) {
  const { runInTx } = deps;
  const repos: QuotationRepos = { quotations: deps.quotations, items: deps.items };

  async function loadPrice(
    trx: Executor,
    servicePriceId: number | null | undefined,
  ): Promise<PriceRef | undefined> {
    if (!servicePriceId) return undefined;
    const price = await deps.prices.findServicePrice(trx, servicePriceId);
    if (!price) throw new BusinessRuleError(`Giá dịch vụ #${servicePriceId} không tồn tại`);
    return price;
  }

  /** Giá kho của dịch vụ visa (UC-D09). */
  async function isVisaPrice(trx: Executor, servicePriceId: number | null | undefined) {
    if (!servicePriceId) return false;
    return !!(await deps.prices.findServicePrice(trx, servicePriceId))?.visaServiceId;
  }

  async function assertBelongs(
    trx: Executor,
    quotationId: number,
    itemIds: number[],
    optionIds: number[] = [],
  ) {
    const [items, options] = await Promise.all([
      itemIds.length ? deps.items.listItems(trx, quotationId) : Promise.resolve([]),
      optionIds.length ? deps.items.listOptions(trx, quotationId) : Promise.resolve([]),
    ]);
    const badItems = itemIds.filter((id) => !items.some((i) => i.id === id));
    const badOptions = optionIds.filter((id) => !options.some((o) => o.id === id));
    if (badItems.length || badOptions.length) {
      throw new BusinessRuleError('Dòng/phương án không thuộc báo giá này', { badItems, badOptions });
    }
  }

  /** Mở transaction, kiểm tra báo giá còn sửa được, chạy fn, trả chi tiết. */
  const mutate = (actorId: number, quotationId: number, fn: (trx: Executor) => Promise<void>) =>
    runInTx(actorId, async (trx) => {
      const q = await requireEditableQuotation(trx, repos, quotationId);
      await assertQuotationManager(trx, q, actorId);
      await fn(trx);
      return loadQuotationDetail(trx, repos, quotationId);
    });

  return {
    addItem: (actorId: number, quotationId: number, input: CreateItemBody) =>
      runInTx(actorId, async (trx) => {
        const q = await requireEditableQuotation(trx, repos, quotationId);
        await assertQuotationManager(trx, q, actorId);
        await assertBelongs(trx, quotationId, [], input.optionIds);
        const { optionIds, dayNumber, serviceCategory, resource, baseCostUnitPrice, meals, ...rest } = input;
        const { salePriceMode: _sale, focMode: _foc, costUnitPrice, ...fields } = rest;
        // UC-D09: không thêm dòng visa vào báo giá (kể cả nhân đôi dòng visa cũ).
        rejectVisa(
          isVisa(serviceCategory) ||
            isVisa(resource?.category) ||
            (await isVisaPrice(trx, fields.servicePriceId)),
        );
        if (resource && dayNumber === undefined)
          throw new BusinessRuleError('Chọn ngày lịch trình cho dịch vụ NCC.');
        if (meals?.length && dayNumber === undefined)
          throw new BusinessRuleError('Chọn ngày lịch trình cho dịch vụ có bữa ăn.');
        if (dayNumber !== undefined)
          fields.tourItemId = await quotationItineraryRepository.linkItem(trx, quotationId, {
            dayNumber,
            serviceCategory,
            name: fields.name,
            quantity: fields.quantity,
            unit: fields.unit,
            servicePriceId: fields.servicePriceId,
            resource,
            meals,
          });
        rejectCostUnitPrice(costUnitPrice);
        const pricing = resolveItemPricing(
          {
            ...fields,
            supplierFocQuantity: fields.supplierFocQuantity ?? 0,
            costUnitPrice: baseCostUnitPrice,
          },
          q,
          await loadPrice(trx, fields.servicePriceId),
        );
        const itemId = await deps.items.insertItem(trx, {
          ...fields,
          ...pricing,
          ...modesOf({ ...rest, ...fields }),
          quotationId,
          itemOrder: fields.itemOrder ?? (await deps.items.nextItemOrder(trx, quotationId)),
        });
        await deps.items.addOptionItems(
          trx,
          optionIds.map((quotationOptionId: number) => ({ quotationOptionId, quotationItemId: itemId })),
        );
        await repriceQuotation(trx, quotationId, [itemId]);
        return loadQuotationDetail(trx, repos, quotationId);
      }),

    updateItem: (actorId: number, quotationId: number, itemId: number, patch: UpdateItemBody) =>
      runInTx(actorId, async (trx) => {
        const q = await requireEditableQuotation(trx, repos, quotationId);
        await assertQuotationManager(trx, q, actorId);
        rejectCostUnitPrice(patch.costUnitPrice);
        const current = await deps.items.findItem(trx, quotationId, itemId);
        if (!current) throw new NotFoundError('dòng báo giá', itemId);
        // UC-D09: dòng visa cũ chỉ còn xem hoặc xoá; không đổi dòng khác sang visa.
        if (await deps.items.isVisaItem(trx, quotationId, itemId))
          throw new BusinessRuleError('Dòng visa cũ chỉ còn xem hoặc xoá. Visa xử lý ở bước đoàn khách.');
        rejectVisa(
          isVisa(patch.serviceCategory) ||
            isVisa(patch.resource?.category) ||
            (await isVisaPrice(trx, patch.servicePriceId)),
        );
        const {
          dayNumber,
          serviceCategory,
          resource,
          baseCostUnitPrice,
          salePriceMode,
          focMode,
          meals,
          ...fields
        } = patch;
        if (resource && patch.servicePriceId === undefined)
          throw new BusinessRuleError('Chọn giá Kho giá hoặc nhập giá thủ công cho dịch vụ mới.');
        if (
          dayNumber !== undefined ||
          serviceCategory !== undefined ||
          fields.servicePriceId ||
          resource ||
          meals !== undefined
        )
          fields.tourItemId = await quotationItineraryRepository.linkItem(trx, quotationId, {
            dayNumber: dayNumber ?? (await quotationItineraryRepository.itemDay(trx, quotationId, itemId)),
            serviceCategory,
            sourceItemId: itemId,
            name: fields.name ?? current.name,
            quantity: fields.quantity ?? current.quantity,
            unit: fields.unit ?? current.unit,
            servicePriceId:
              fields.servicePriceId === undefined ? current.servicePriceId : fields.servicePriceId,
            resource,
            meals,
          });
        const priceChanged = PRICE_FIELDS.some((k) => patch[k] !== undefined);
        const qtyChanged = patch.quantity !== undefined || patch.supplierFocQuantity !== undefined;
        // Đổi giá kho → bỏ giá nguồn/tỷ giá/đơn vị cũ để lấy theo giá mới; đổi tiền nguồn → suy lại tỷ giá.
        const reset =
          patch.servicePriceId !== undefined
            ? {
                sourceUnitPrice: undefined,
                sourceCurrencyCode: undefined,
                conversionRate: undefined,
                unit: patch.servicePriceId ? undefined : current.unit,
              }
            : patch.sourceCurrencyCode !== undefined
              ? { conversionRate: undefined }
              : {};
        const merged = { ...current, ...reset, ...compact(patch) };
        const pricing = resolveItemPricing(
          {
            ...merged,
            // Tính lại giá vốn/số lượng khi đầu vào liên quan đổi mà không gửi giá trị mới.
            // Giá vốn gốc: nhập tay (baseCostUnitPrice) hoặc suy lại từ giá nguồn.
            costUnitPrice:
              baseCostUnitPrice ?? (priceChanged ? undefined : Number(current.baseCostUnitPrice)),
            costQuantity: patch.costQuantity ?? (qtyChanged ? undefined : current.costQuantity),
            saleQuantity:
              patch.saleQuantity ?? (patch.quantity !== undefined ? undefined : current.saleQuantity),
            unitPrice: patch.unitPrice ?? current.unitPrice,
          },
          q,
          priceChanged ? await loadPrice(trx, merged.servicePriceId) : undefined,
        );
        const modes = modesOf(patch);
        await deps.items.updateItem(trx, itemId, {
          ...fields,
          ...pricing,
          salePriceMode: salePriceMode ?? (patch.unitPrice !== undefined ? 'MANUAL' : undefined),
          focMode: focMode ?? (modes.focMode === 'MANUAL' ? 'MANUAL' : undefined),
        });
        await repriceQuotation(trx, quotationId, [itemId]);
        return loadQuotationDetail(trx, repos, quotationId);
      }),

    saveDay: (
      actorId: number,
      quotationId: number,
      input: {
        dayNumber: number;
        title: string;
        description: string | null;
        administrativeAreaId?: number | null;
        nights?: number;
      },
    ) =>
      mutate(actorId, quotationId, async (trx) => {
        if ((await deps.quotations.listCostEstimates(trx, quotationId)).length) {
          throw new BusinessRuleError('Báo giá đã có dự toán: tạo phiên bản mới thay vì sửa lịch trình.');
        }
        return quotationItineraryRepository.saveDay(
          trx,
          quotationId,
          input.dayNumber,
          input.title,
          input.description,
          { administrativeAreaId: input.administrativeAreaId, nights: input.nights },
        );
      }),

    removeItem: (actorId: number, quotationId: number, itemId: number) =>
      mutate(actorId, quotationId, async (trx) => {
        if (!(await deps.items.deleteItem(trx, quotationId, itemId)))
          throw new NotFoundError('dòng báo giá', itemId);
      }),

    createOption: (actorId: number, quotationId: number, input: CreateOptionBody) =>
      mutate(actorId, quotationId, async (trx) => {
        await assertBelongs(trx, quotationId, input.itemIds);
        if (input.isSelected) await deps.items.unselectOtherOptions(trx, quotationId);
        const option = await deps.items.insertOption(trx, {
          quotationId,
          code: input.code,
          name: input.name,
          isSelected: input.isSelected,
        });
        await deps.items.replaceOptionItems(trx, option.id, input.itemIds);
      }),

    setOptionItems: (actorId: number, quotationId: number, optionId: number, itemIds: number[]) =>
      mutate(actorId, quotationId, async (trx) => {
        await assertBelongs(trx, quotationId, itemIds, [optionId]);
        await deps.items.replaceOptionItems(trx, optionId, [...new Set(itemIds)]);
      }),

    selectOption: (actorId: number, quotationId: number, optionId: number) =>
      mutate(actorId, quotationId, async (trx) => {
        await assertBelongs(trx, quotationId, [], [optionId]);
        await deps.items.unselectOtherOptions(trx, quotationId, optionId);
        await deps.items.markOptionSelected(trx, optionId);
      }),

    setPaxTiers: (
      actorId: number,
      quotationId: number,
      tiers: { minPayingGuests: number; maxPayingGuests: number }[],
    ) => mutate(actorId, quotationId, (trx) => deps.items.replacePaxTiers(trx, quotationId, tiers)),

    setTerms: (
      actorId: number,
      quotationId: number,
      terms: { termType: string; content: string; languageCode: string }[],
    ) => mutate(actorId, quotationId, (trx) => deps.items.replaceTerms(trx, quotationId, terms)),
  };
}

export type QuotationItemsService = ReturnType<typeof createQuotationItemsService>;
