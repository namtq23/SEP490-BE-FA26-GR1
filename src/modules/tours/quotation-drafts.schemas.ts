import { z } from '../../docs/zod.js';

const MAX_PAYLOAD_CHARS = 200_000;

/**
 * Nháp form "Tạo báo giá cho đoàn": FE gửi nguyên trạng thái form (đối tác, đoàn, số lượng từng
 * dòng…) dưới dạng object; server chỉ lưu, không diễn giải — bấm Tạo mới kiểm tra đầy đủ.
 */
export const DraftBodySchema = z.strictObject({
  payload: z
    .record(z.string(), z.unknown())
    .refine((v) => JSON.stringify(v).length <= MAX_PAYLOAD_CHARS, 'Nháp quá lớn.'),
});
export const DraftSchema = z.object({
  tourId: z.number().int(),
  payload: z.record(z.string(), z.unknown()),
  updatedAt: z.string(),
});
export const DraftSummarySchema = z.object({
  tourId: z.number().int(),
  tourCode: z.string(),
  tourName: z.string(),
  durationDays: z.number().int(),
  payload: z.record(z.string(), z.unknown()),
  updatedAt: z.string(),
});
export type DraftBody = z.infer<typeof DraftBodySchema>;
