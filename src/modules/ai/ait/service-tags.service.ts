import type { Executor } from '../../../db/database.js';
import type { TxRunner } from '../../../db/transaction.js';
import { BusinessRuleError, NotFoundError } from '../../../shared/errors/index.js';
import type { AiCore } from '../ai-core.js';
import { redact } from '../redact.js';
import { opinionsRepository } from './opinions.repository.js';
import { serviceTagsRepository as repo } from './service-tags.repository.js';
import { TagExtractionSchema, TAG_PROMPT_V1, type TagTarget } from './service-tags.schemas.js';

export function createServiceTagsService({
  db,
  runInTx,
  core,
}: {
  db: Executor;
  runInTx: TxRunner;
  core: Pick<AiCore, 'callModel'>;
}) {
  const exists = async (target: TagTarget) => {
    if (!(await repo.targetExists(db, target))) throw new NotFoundError('dịch vụ', target.targetId);
  };
  return {
    async list(target: TagTarget) {
      await exists(target);
      return repo.list(db, target);
    },
    async add(actorId: number, target: TagTarget & { tag: string }) {
      await exists(target);
      return runInTx(actorId, (trx) =>
        repo.add(
          trx,
          { targetType: target.targetType, targetId: target.targetId },
          {
            tag: target.tag,
            source: 'MANUAL',
            status: 'CONFIRMED',
            decidedBy: actorId,
            decidedAt: new Date(),
          },
        ),
      );
    },
    async review(actorId: number, id: number, status: string) {
      if (!(await repo.find(db, id))) throw new NotFoundError('nhãn', id);
      return runInTx(actorId, (trx) => repo.review(trx, id, status, actorId));
    },
    async suggest(actorId: number, ids: number[]) {
      for (const id of ids) await exists({ targetType: 'RESTAURANT', targetId: id });
      const jobs = await runInTx(actorId, async (trx) => {
        const result: number[] = [];
        for (const id of new Set(ids))
          result.push((await opinionsRepository.queue(trx, 'SERVICE_TAG', id)).id);
        return result;
      });
      return { jobId: jobs[0], jobIds: jobs };
    },
    async process(restaurantId: number, actorId: number) {
      const restaurant = await repo.restaurant(db, restaurantId);
      if (!restaurant) throw new NotFoundError('nhà hàng', restaurantId);
      const menus = await repo.menus(db, restaurantId);
      const text = redact(JSON.stringify({ cuisine: restaurant.cuisineType, menus })).text;
      if (text.length > 30000) throw new BusinessRuleError('Nội dung menu quá dài để gợi ý nhãn');
      const result = await core.callModel({
        feature: 'AIT_TAG',
        userId: null,
        requestRef: `restaurant:${restaurantId}`,
        schemaName: 'ServiceTags',
        schema: TagExtractionSchema,
        system: TAG_PROMPT_V1,
        user: `<<<MENU>>>\n${text}\n<<<END_MENU>>>`,
      });
      await runInTx(actorId, async (trx) => {
        for (const tag of result.tags)
          await repo.add(
            trx,
            { targetType: 'RESTAURANT', targetId: restaurantId },
            { tag: tag.tag, evidence: redact(tag.evidence).text, source: 'AI', status: 'SUGGESTED' },
          );
      });
      return { suggested: result.tags.length };
    },
  };
}
