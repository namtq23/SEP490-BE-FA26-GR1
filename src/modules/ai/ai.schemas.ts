import { z } from '../../docs/zod.js';
import { KNOWLEDGE_SOURCE_TYPES } from './knowledge.types.js';

export const ReindexBodySchema = z
  .strictObject({
    sourceTypes: z.array(z.enum(KNOWLEDGE_SOURCE_TYPES)).min(1),
  })
  .openapi('AiReindexInput');

export const ReindexResultSchema = z.object({ queued: z.number().int() }).openapi('AiReindexResult');
