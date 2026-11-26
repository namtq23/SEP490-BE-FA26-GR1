import { z } from '../../docs/zod.js';

export const QuotationCollaboratorSchema = z
  .object({
    userId: z.number().int(),
    employeeCode: z.string(),
    fullName: z.string(),
    grantedAt: z.string().openapi({ format: 'date-time' }),
  })
  .openapi('QuotationCollaborator');

export const CollaboratorCandidateSchema = z
  .object({ userId: z.number().int(), employeeCode: z.string(), fullName: z.string() })
  .openapi('QuotationCollaboratorCandidate');

export const SetCollaboratorsBodySchema = z
  .object({
    userIds: z
      .array(z.number().int().positive())
      .max(50)
      .openapi({ description: 'Danh sách đầy đủ người cùng sửa (thay thế danh sách cũ); [] = thu hồi hết' }),
  })
  .openapi('SetQuotationCollaboratorsBody');

export type SetCollaboratorsBody = z.infer<typeof SetCollaboratorsBodySchema>;
