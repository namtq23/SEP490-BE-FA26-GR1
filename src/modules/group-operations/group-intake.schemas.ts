import { z } from '../../docs/zod.js';
import { GuestInput } from './group-operations.schemas.js';
export const IntakeDocumentInput = z.object({
  name: z.string().trim().min(1).max(200),
  kind: z.enum(['PARTNER', 'SUPPLEMENT', 'RESULT']).default('PARTNER'),
  contentBase64: z.string().min(4).max(6990508),
});
export const GuestImportInput = z.object({
  revision: z.number().int().positive(),
  guests: z
    .array(
      GuestInput.extend({
        images: z
          .object({
            passport: z
              .object({
                name: z.string().trim().min(1).max(200),
                contentBase64: z.string().min(4).max(2796204),
              })
              .optional(),
            portrait: z
              .object({
                name: z.string().trim().min(1).max(200),
                contentBase64: z.string().min(4).max(2796204),
              })
              .optional(),
          })
          .optional(),
      }),
    )
    .min(1)
    .max(500),
});
export const DocumentParams = z.object({
  id: z.coerce.number().int().positive(),
  documentId: z.coerce.number().int().positive(),
});
