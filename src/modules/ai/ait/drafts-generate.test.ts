import { describe, expect, it } from 'vitest';
import { toStrictJsonSchema } from '../json-schema.js';
import { fromDaySlots, planDaySlotsSchema } from './drafts-generate.js';

const day = (dayNumber: number) => ({
  dayNumber,
  title: `Ngày ${dayNumber}`,
  areaRef: 'K1',
  overnightAreaRef: null,
  items: [],
  description: '',
  why: [],
});
const plan = { title: 'Nháp', assumptions: [], openQuestions: [] };

describe('planDaySlotsSchema', () => {
  it('gửi mô hình mỗi ngày một ô bắt buộc nên không trả thiếu ngày được', () => {
    const json = toStrictJsonSchema(planDaySlotsSchema(3)) as {
      properties: { days: { required: string[]; additionalProperties: boolean } };
    };
    expect(json.properties.days.required).toEqual(['day1', 'day2', 'day3']);
    expect(json.properties.days.additionalProperties).toBe(false);
    expect(planDaySlotsSchema(3).safeParse({ ...plan, days: { day1: day(1) } }).success).toBe(false);
  });

  it('đưa ô ngày về mảng days theo thứ tự', () => {
    const slotted = planDaySlotsSchema(3).parse({
      ...plan,
      days: { day3: day(3), day1: day(1), day2: day(2) },
    });
    expect(fromDaySlots(slotted, 3).days.map((d) => d.dayNumber)).toEqual([1, 2, 3]);
  });
});
