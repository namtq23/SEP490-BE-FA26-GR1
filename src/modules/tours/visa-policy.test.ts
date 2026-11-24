import { describe, expect, it } from 'vitest';
import { BusinessRuleError } from '../../shared/errors/index.js';
import { isVisa, rejectVisa, VISA_REMOVED_MESSAGE } from './visa-policy.js';

describe('visa policy (UC-D09)', () => {
  it('recognises only the VISA category', () => {
    expect(isVisa('VISA')).toBe(true);
    for (const c of ['ACCOMMODATION', 'DINING', 'ATTRACTION', 'TRANSPORT', null, undefined])
      expect(isVisa(c)).toBe(false);
  });

  it('rejects with a 422 business error pointing to the guest-list step', () => {
    expect(() => rejectVisa(true)).toThrow(BusinessRuleError);
    expect(() => rejectVisa(true)).toThrow(VISA_REMOVED_MESSAGE);
    expect(() => rejectVisa(false)).not.toThrow();
  });
});
