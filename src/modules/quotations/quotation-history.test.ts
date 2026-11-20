import { describe, expect, it } from 'vitest';
import { versionSummary } from './quotation-history.repository.js';
const approved = { id: 1, versionNumber: 1, status: 'CONFIRMED', confirmedAt: '2026-11-18' };
describe('quotation version summary', () => {
  it('keeps confirmed v1 applied while v2 is draft or sent', () => {
    for (const status of ['DRAFT', 'SENT'])
      expect(
        versionSummary([{ id: 2, versionNumber: 2, status, confirmedAt: null }, approved], 1),
      ).toMatchObject({ latestVersionId: 2, appliedVersionId: 1 });
  });
  it('can select an older approval without rewriting history or choosing the highest number', () => {
    expect(versionSummary([{ ...approved, id: 2, versionNumber: 2 }, approved], 1).appliedVersionId).toBe(1);
    expect(approved.status).toBe('CONFIRMED');
  });
  it('does not reactivate an older approval after the newest approval is archived', () => {
    expect(
      versionSummary([{ ...approved, id: 2, versionNumber: 2, status: 'ARCHIVED' }, approved], 2)
        .appliedVersionId,
    ).toBeNull();
    expect(versionSummary([], null)).toMatchObject({ latestVersionId: null, appliedVersionId: null });
    expect(versionSummary([approved], null).appliedVersionId).toBeNull();
  });
});
