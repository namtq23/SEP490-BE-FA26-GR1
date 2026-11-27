import type { IdParamSchema } from '../../docs/common.schemas.js';
import type { HandlerInput } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { isOwnOnlyViewer } from './quotation-access.js';
import { senderOf } from './quotation-send.js';
import type * as I from './quotation-items.schemas.js';
import type { QuotationItemsService } from './quotation-items.service.js';
import type * as S from './quotations.schemas.js';
import type { QuotationsService } from './quotations.service.js';

type Id = typeof IdParamSchema;
type ById<B = undefined> = HandlerInput<Id, undefined, B>;
type ByItem<B = undefined> = HandlerInput<typeof I.ItemParamsSchema, undefined, B>;
type ByOption<B = undefined> = HandlerInput<typeof I.OptionParamsSchema, undefined, B>;

export function createQuotationsController(s: QuotationsService, items: QuotationItemsService) {
  return {
    list: ({ user, query }: HandlerInput<undefined, typeof S.QuotationListQuerySchema, undefined>) =>
      s.list(user.id, query, user.permissions.has(Permission.QuotationApprove), isOwnOnlyViewer(user.permissions)),
    get: ({ params }: ById) => s.get(params.id),
    history: ({ params }: ById) => s.history(params.id),
    statusHistory: ({ params }: ById) => s.statusHistory(params.id),
    create: ({ user, body }: HandlerInput<undefined, undefined, typeof S.CreateQuotationBodySchema>) =>
      s.create(user.id, body),
    update: ({ user, params, body }: ById<typeof S.UpdateQuotationBodySchema>) =>
      s.update(user.id, params.id, body),

    send: ({ user, params }: ById) => s.send(senderOf(user), params.id),
    confirm: ({ user, params }: ById) => s.confirm(user.id, params.id),
    applyVersion: ({ user, params }: ById) => s.applyVersion(user.id, params.id),
    remove: ({ user, params }: ById<undefined>) => s.remove(user.id, params.id),
    cancel: ({ user, params, body }: ById<typeof S.CancelQuotationBodySchema>) =>
      s.cancel(user.id, params.id, body.reason),
    review: ({ user, params, body }: ById<typeof S.ReviewQuotationBodySchema>) =>
      s.markUnderReview(user.id, params.id, body.reason),
    duplicate: ({ user, params }: ById) => s.duplicate(user.id, params.id),
    createVersion: ({ user, params, body }: ById<typeof S.CreateVersionBodySchema>) =>
      s.createVersion(user.id, params.id, body),
    generateCostEstimate: ({ user, params, body }: ById<typeof S.CreateCostEstimateBodySchema>) =>
      s.generateCostEstimate(user.id, params.id, body),
    listCostEstimates: ({ params }: ById) => s.listCostEstimates(params.id),
    snapshot: ({ params }: ById) => s.snapshot(params.id),

    addItem: ({ user, params, body }: ById<typeof I.CreateItemBodySchema>) =>
      items.addItem(user.id, params.id, body),
    saveDay: ({ user, params, body }: ById<typeof I.SaveQuotationDaySchema>) =>
      items.saveDay(user.id, params.id, body),
    updateItem: ({ user, params, body }: ByItem<typeof I.UpdateItemBodySchema>) =>
      items.updateItem(user.id, params.id, params.itemId, body),
    removeItem: ({ user, params }: ByItem) => items.removeItem(user.id, params.id, params.itemId),
    createOption: ({ user, params, body }: ById<typeof I.CreateOptionBodySchema>) =>
      items.createOption(user.id, params.id, body),
    setOptionItems: ({ user, params, body }: ByOption<typeof I.SetOptionItemsBodySchema>) =>
      items.setOptionItems(user.id, params.id, params.optionId, body.itemIds),
    selectOption: ({ user, params }: ByOption) => items.selectOption(user.id, params.id, params.optionId),
    setPaxTiers: ({ user, params, body }: ById<typeof I.SetPaxTiersBodySchema>) =>
      items.setPaxTiers(user.id, params.id, body.tiers),
    setTerms: ({ user, params, body }: ById<typeof I.SetTermsBodySchema>) =>
      items.setTerms(user.id, params.id, body.terms),
  };
}

export type QuotationsController = ReturnType<typeof createQuotationsController>;
