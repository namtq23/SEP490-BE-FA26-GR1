import { describe, expect, it } from 'vitest';
import { parseCsv } from './feedback-csv.js';
import type { FeedbackCriterionDef } from './feedback-criteria.js';
import { mapFeedbackRows } from './feedback-rows.js';

const CRITERIA: FeedbackCriterionDef[] = ['GUIDE', 'ITINERARY', 'HOTEL', 'MEAL', 'TRANSPORT', 'SAFETY', 'VALUE', 'OVERALL'].map(
  (code) => ({ code, label: { vi: code, en: code, zh: code }, isActive: true }),
);

const GOOGLE_HEADER = [
  'Timestamp',
  '[TOUR_CODE] Mã tour / Tour code / 团号',
  '[NAME] Họ tên / Full name / 姓名',
  '[GUIDE] Hướng dẫn viên / Tour guide / 导游',
  '[HOTEL] Khách sạn / Hotel / 酒店',
  '[RECOMMEND] … (0–10)',
  '[BEST] Điều bạn hài lòng nhất',
  '[CONSENT] Đồng ý liên hệ',
].join(',');

describe('parseCsv', () => {
  it('handles BOM, quoted commas, escaped quotes and embedded newlines', () => {
    const rows = parseCsv('\uFEFFa,b\r\n"x, y","say ""hi""\nthere"\r\n\r\n');
    expect(rows).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"\nthere'],
    ]);
  });

  it('detects semicolon and tab delimiters from the header line', () => {
    expect(parseCsv('a;b\n1;2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(parseCsv('a\tb\n1\t2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
});

describe('mapFeedbackRows (UC-D06)', () => {
  const map = (body: string, quotationNumber = 'BG-0001') => {
    const r = mapFeedbackRows(parseCsv(`${GOOGLE_HEADER}\n${body}`), 'GOOGLE_FORM', quotationNumber, CRITERIA);
    if ('error' in r) throw new Error(r.error);
    return r;
  };

  it('maps columns by [CODE], parses ratings like "5分" and consent in three languages', () => {
    const { rows, missingCriteria } = map('2026/11/24 10:00,bg-0001,LI WEI,5分,4,9,Great guide,是');
    expect(rows[0]).toMatchObject({
      rowNumber: 2,
      status: 'ok',
      tourCode: 'bg-0001',
      respondentName: 'LI WEI',
      ratings: { GUIDE: 5, HOTEL: 4 },
      recommendScore: 9,
      bestComment: 'Great guide',
      contactConsent: true,
      submittedAtText: '2026/11/24 10:00',
    });
    expect(missingCriteria).toEqual(expect.arrayContaining(['ITINERARY', 'MEAL']));
  });

  it('marks rows without tour code, of another tour, and with out-of-range scores', () => {
    const { rows } = map(['t1,,A,5,5,10,,', 't2,BG-0099,B,5,5,10,,', 't3,BG-0001,C,7,5,11,,'].join('\n'));
    expect(rows.map((r) => r.status)).toEqual(['no_tour_code', 'other_tour', 'invalid']);
    expect(rows[2]!.errors).toHaveLength(2);
  });

  it('skips unanswered ratings instead of failing the row', () => {
    const { rows } = map('t1,BG-0001,A,,3,,,Không');
    expect(rows[0]).toMatchObject({ status: 'ok', ratings: { HOTEL: 3 }, contactConsent: false });
  });

  it('gives the same hash to the same answers even when extra columns differ', () => {
    const a = map('t1,BG-0001,A,5,5,10,x,Yes').rows[0]!;
    const withExtra = mapFeedbackRows(
      parseCsv(`${GOOGLE_HEADER},序号\nt1,BG-0001,A,5,5,10,x,Yes,77`),
      'GOOGLE_FORM',
      'BG-0001',
      CRITERIA,
    );
    if ('error' in withExtra) throw new Error(withExtra.error);
    expect(withExtra.rows[0]!.responseHash).toBe(a.responseHash);
  });

  it('accepts a column of a disabled criterion but only reports active criteria as missing', () => {
    const criteria = [...CRITERIA, { code: 'SHOPPING2', label: { vi: 'x', en: 'x', zh: 'x' }, isActive: false }];
    const csv = ['[TOUR_CODE] t,[SHOPPING2] old', 'BG-0001,3'].join('\n');
    const r = mapFeedbackRows(parseCsv(csv), 'GOOGLE_FORM', 'BG-0001', criteria);
    if ('error' in r) throw new Error(r.error);
    expect(r.rows[0]!.ratings).toEqual({ SHOPPING2: 3 });
    expect(r.missingCriteria).not.toContain('SHOPPING2');
    expect(r.missingCriteria).toHaveLength(8);
  });

  it('rejects a file that has no criterion column', () => {
    const r = mapFeedbackRows(parseCsv('Timestamp,Name\nt1,A'), 'WENJUANXING', 'BG-0001', CRITERIA);
    expect(r).toHaveProperty('error');
  });
});
