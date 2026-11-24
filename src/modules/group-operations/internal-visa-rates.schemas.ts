import { z } from '../../docs/zod.js';
import { RateInput } from './group-operations.schemas.js';
export const EditVisaRateInput = z.object({ revision: z.number().int().positive(), input: RateInput });
export const VisaRateActionInput = z.object({
  action: z.enum(['SUBMIT', 'APPROVE', 'RETURN']),
  revision: z.number().int().positive(),
  note: z.string().trim().min(1).max(2000),
});
