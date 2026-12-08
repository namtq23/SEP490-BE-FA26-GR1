import { z } from 'zod';

export const MarketAffinityBodySchema = z.object({
  marketAId: z.number().int().positive(),
  marketBId: z.number().int().positive(),
  /** Mức gần nhau, ví dụ TW–HK 0,7; TW–CN 0,5 (§7.6). */
  weight: z.number().gt(0).lte(1).multipleOf(0.01),
});
export type MarketAffinityBody = z.infer<typeof MarketAffinityBodySchema>;

const Market = z.object({ id: z.number(), name: z.string() });
export const MarketAffinityListSchema = z.array(
  z.object({ id: z.number(), weight: z.number(), updatedAt: z.unknown(), marketA: Market, marketB: Market }),
);
