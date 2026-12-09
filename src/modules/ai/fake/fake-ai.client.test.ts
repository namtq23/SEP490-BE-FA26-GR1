import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { ItineraryModelSchema } from '../ait/drafts.schemas.js';
import { FeedbackOpinionExtractionSchema } from '../ait/opinions.schemas.js';
import type { PlanCandidate, PlanRules } from '../ait/planning.types.js';
import { TagExtractionSchema } from '../ait/service-tags.schemas.js';
import { AnswerSchema, RewriteSchema } from '../ask/ask-prompts.js';
import { toStrictJsonSchema } from '../json-schema.js';
import { extractionSchema } from '../parse/extraction.schema.js';
import { ReasonsSchema } from '../suggestions/suggestion-reasons.js';
import { createLocalFakeAiClient } from './fake-ai.client.js';

const client = createLocalFakeAiClient();
async function ask<T>(schemaName: string, schema: z.ZodType<T>, user: string): Promise<T> {
  const res = await client.chat({
    model: 'fake',
    system: '',
    user,
    schemaName,
    jsonSchema: toStrictJsonSchema(schema),
  });
  return schema.parse(JSON.parse(res.content!));
}

const cand = (over: Partial<PlanCandidate>): PlanCandidate => ({
  ref: 'X',
  kind: 'ATTRACTION',
  id: 1,
  targetId: 1,
  name: 'x',
  aliases: [],
  areaId: 10,
  stars: null,
  tags: [],
  suggestedTags: [],
  validDays: [1, 2, 3],
  prefScore: 0,
  popularity: 0,
  hours: null,
  origin: null,
  destination: null,
  vehicleTypeId: null,
  minimumGuests: null,
  ...over,
});

describe('createLocalFakeAiClient', () => {
  it('builds a plan that follows the frame, dietary tags, no-shopping and transfers', async () => {
    const rules: PlanRules = {
      durationDays: 3,
      noShopping: true,
      dietary: ['VEGETARIAN_OK'],
      maxDriveHours: 5,
      maxAttractions: 3,
      guests: 10,
      musts: [],
      expectedAreas: [
        { day: 1, areaId: 10, overnightAreaId: 10 },
        { day: 2, areaId: 20, overnightAreaId: 20 },
        { day: 3, areaId: 20, overnightAreaId: null },
      ],
    };
    const candidates = [
      cand({ ref: 'H1', kind: 'ACCOMMODATION', areaId: 10 }),
      cand({ ref: 'H2', kind: 'ACCOMMODATION', areaId: 20 }),
      cand({ ref: 'R1', kind: 'DINING', areaId: 10, tags: ['VEGETARIAN_OK'] }),
      cand({ ref: 'R2', kind: 'DINING', areaId: 10 }),
      cand({ ref: 'A1', targetId: 1, areaId: 10 }),
      cand({ ref: 'A2', targetId: 2, areaId: 10, tags: ['SHOPPING'] }),
      cand({
        ref: 'V1',
        kind: 'TRANSPORT',
        areaId: null,
        origin: 'Hà Nội',
        destination: 'Hạ Long',
        hours: 3,
      }),
    ];
    const areas = [
      { id: 10, name: 'Hà Nội', ref: 'K10' },
      { id: 20, name: 'Hạ Long', ref: 'K20' },
    ];
    const plan = await ask(
      'ItineraryPlan',
      ItineraryModelSchema,
      JSON.stringify({ rules, areas, candidates }),
    );
    expect(plan.days.map((d) => [d.areaRef, d.overnightAreaRef])).toEqual([
      ['K10', 'K10'],
      ['K20', 'K20'],
      ['K20', null],
    ]);
    const refs = plan.days.map((d) => d.items.map((i) => i.ref));
    expect(refs[0]).toEqual(expect.arrayContaining(['A1', 'R1', 'H1']));
    expect(refs.flat()).not.toContain('A2');
    expect(refs.flat()).not.toContain('R2');
    expect(refs[1]).toEqual(expect.arrayContaining(['V1', 'H2']));
  });

  it('extracts one opinion per sentence with keyword polarity', async () => {
    const out = await ask(
      'FeedbackOpinionExtraction',
      FeedbackOpinionExtractionSchema,
      'trip\n<<<FEEDBACK id=7 nationality=TW>>>\n行程太赶了。酒店很好\n<<<END_FEEDBACK>>>',
    );
    expect(out.responses[0]).toMatchObject({ feedbackId: 7, language: 'zh' });
    expect(out.responses[0]!.opinions.map((o) => [o.aspect, o.polarity])).toEqual([
      ['PACE', 'NEG'],
      ['HOTEL_QUALITY', 'POS'],
    ]);
  });

  it('answers the remaining schemas with valid JSON', async () => {
    const tags = await ask(
      'ServiceTags',
      TagExtractionSchema,
      '<<<MENU>>>\n{"menus":"Set chay"}\n<<<END_MENU>>>',
    );
    expect(tags.tags.map((t) => t.tag)).toContain('VEGETARIAN_OK');
    const reasons = await ask(
      'TourSuggestionReasons',
      ReasonsSchema,
      'Yêu cầu\n\n### tourId 5\nDữ kiện đã so (luôn đúng):\nCùng 3 tỉnh\nTài liệu',
    );
    expect(reasons.candidates).toEqual([expect.objectContaining({ tourId: 5 })]);
    expect((await ask('AskRewrite', RewriteSchema, 'Hôm nay: x\n\nGiá phòng bao nhiêu?')).intent).toBe(
      'PRICE_FACT',
    );
    expect((await ask('AskAnswer', AnswerSchema, 'NGUỒN:\n\n')).notFound).toBe(true);
    const parsed = await ask(
      'TourRequestExtraction',
      extractionSchema(['Hà Nội', 'Ninh Bình']),
      'Hôm nay: x\nVăn bản yêu cầu:\n<<<\nĐoàn 20 khách, 4 ngày Ninh Bình và Hà Nội\n>>>',
    );
    expect(parsed).toMatchObject({ durationDays: 4, guests: { adults: 20 } });
    expect(parsed.destinations.map((d) => d.province)).toEqual(['Ninh Bình', 'Hà Nội']);
  });

  it('uses FEEDBACK evidence: avoids criticised services, keeps praised ones, cites feedbackIds', async () => {
    const rules: PlanRules = {
      durationDays: 2,
      noShopping: false,
      dietary: [],
      maxDriveHours: 5,
      maxAttractions: 2,
      guests: 10,
      musts: [],
      expectedAreas: [
        { day: 1, areaId: 10, overnightAreaId: 10 },
        { day: 2, areaId: 10, overnightAreaId: null },
      ],
    };
    const candidates = [
      cand({ ref: 'R1', kind: 'DINING', targetId: 7, name: 'Hải sản R7', prefScore: 0.9 }),
      cand({ ref: 'R2', kind: 'DINING', targetId: 11, name: 'Chay' }),
      cand({ ref: 'H1', kind: 'ACCOMMODATION', targetId: 3, name: 'KS' }),
    ];
    const FEEDBACK = [
      {
        target: { type: 'RESTAURANT', id: 7 },
        aspect: 'FOOD_DIETARY',
        score: -0.5,
        groupCount: 3,
        feedbackIds: [81, 82],
      },
      {
        target: { type: 'HOTEL', id: 3 },
        aspect: 'HOTEL_QUALITY',
        score: 0.6,
        groupCount: 2,
        feedbackIds: [83],
      },
    ];
    const plan = await ask(
      'ItineraryPlan',
      ItineraryModelSchema,
      JSON.stringify({ rules, areas: [{ id: 10, name: 'Hà Nội', ref: 'K10' }], candidates, FEEDBACK }),
    );
    const day1 = plan.days[0]!;
    expect(day1.items.find((i) => i.meals.includes('L'))).toMatchObject({ ref: 'R2', source: 'MARKET_RISK' });
    expect(day1.items.find((i) => i.ref === 'H1')?.source).toBe('MARKET_STRENGTH');
    expect(day1.why.map((w) => w.feedbackIds)).toEqual(expect.arrayContaining([[81, 82], [83]]));
  });

  it('embeds deterministically', async () => {
    const a = await client.embed('m', ['Hà Nội', 'Hà Nội']);
    expect(a.vectors[0]).toEqual(a.vectors[1]);
  });
});
