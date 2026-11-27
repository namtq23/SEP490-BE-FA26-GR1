import { describe, expect, it } from 'vitest';
import { NO_MATCH_NOTE, toResponse } from './suggestion-response.js';
import type { SuggestionRow } from './suggestions.repository.js';

function row(overrides: Partial<SuggestionRow & { createdAt?: Date }> = {}) {
  return {
    tourId: 1,
    rank: 1,
    score: 0.8,
    scoreParts: {
      area: 1,
      days: 1,
      stars: 1,
      market: 0,
      semantic: 0,
      meta: {
        name: 'Tour A',
        kind: 'TEMPLATE' as const,
        confirmedCount: 2,
        currency: 'USD',
        paying: 10,
        foc: 1,
        estimateError: null,
      },
    },
    estimatedPricePerPerson: 50,
    missingPriceCount: 0,
    reason: 'Hợp yêu cầu',
    differences: ['Thiếu X'],
    ...overrides,
  };
}

describe('toResponse', () => {
  it('đánh dấu excluded.tooFewMatches và note khi không có ứng viên', () => {
    const res = toResponse(new Date('2026-01-01'), 5, [], { amount: null, currency: 'USD' });
    expect(res.candidates).toEqual([]);
    expect(res.excluded).toEqual({ tooFewMatches: true, note: NO_MATCH_NOTE });
    expect(res.computedAt).toBe(new Date('2026-01-01').toISOString());
  });

  it('dùng createdAt mới nhất trong các hàng làm computedAt khi có', () => {
    const older = new Date('2026-01-01');
    const newer = new Date('2026-02-01');
    const res = toResponse(new Date('2026-03-01'), 5, [row({ createdAt: older }), row({ createdAt: newer, tourId: 2 })], {
      amount: null,
      currency: 'USD',
    });
    expect(res.computedAt).toBe(newer.toISOString());
  });

  it('trả estimate=null và estimateError khi chưa ước tính giá', () => {
    const res = toResponse(
      new Date(),
      5,
      [
        row({
          estimatedPricePerPerson: null,
          scoreParts: {
            area: 1,
            days: 1,
            stars: 1,
            market: 0,
            semantic: 0,
            meta: {
              name: 'Tour B',
              kind: 'TEMPLATE',
              confirmedCount: 0,
              currency: null,
              paying: null,
              foc: null,
              estimateError: 'Chưa ước tính',
            },
          },
        }),
      ],
      { amount: null, currency: 'USD' },
    );
    expect(res.candidates[0]!.estimate).toBeNull();
    expect((res.candidates[0]! as { estimateError?: string }).estimateError).toBe('Chưa ước tính');
  });

  it('tính withinBudget/budgetGap bằng budgetFit khi có estimate và cùng tiền tệ', () => {
    const res = toResponse(new Date(), 5, [row({ estimatedPricePerPerson: 40 })], {
      amount: 50,
      currency: 'USD',
    });
    expect(res.candidates[0]!.estimate).toMatchObject({
      pricePerPerson: 40,
      currency: 'USD',
      withinBudget: true,
      budgetGap: -10,
    });
  });

  it('withinBudget null khi khác tiền tệ ngân sách', () => {
    const res = toResponse(new Date(), 5, [row({ estimatedPricePerPerson: 40 })], {
      amount: 50,
      currency: 'VND',
    });
    expect(res.candidates[0]!.estimate).toMatchObject({ withinBudget: null, budgetGap: null });
  });

  it('giữ reason/differences và confirmedCount từ meta', () => {
    const res = toResponse(new Date(), 5, [row()], { amount: null, currency: 'USD' });
    expect(res.candidates[0]).toMatchObject({
      reason: 'Hợp yêu cầu',
      differences: ['Thiếu X'],
      confirmedCount: 2,
      name: 'Tour A',
      kind: 'TEMPLATE',
    });
  });
});
