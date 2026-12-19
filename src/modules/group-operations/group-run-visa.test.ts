import { describe, expect, it } from 'vitest';
import { BusinessRuleError } from '../../shared/errors/index.js';
import { assertVisaReadyToRun } from './group-run-visa.js';

const g = (fullName: string, needsVisa: boolean, visaStatus: string) => ({ fullName, needsVisa, visaStatus });

describe('assertVisaReadyToRun', () => {
  it('cho chạy khi mọi khách cần visa đã bàn giao, khách không cần visa bỏ qua', () => {
    expect(() => assertVisaReadyToRun([g('A', true, 'DELIVERED'), g('B', false, 'MISSING')])).not.toThrow();
    expect(() => assertVisaReadyToRun([])).not.toThrow();
  });

  it('chặn khi còn khách cần visa chưa bàn giao, nêu tên và số khách', () => {
    const guests = [
      g('A', true, 'DELIVERED'),
      g('B', true, 'RESULT_READY'),
      g('C', true, 'MISSING'),
      g('D', true, 'READY'),
      g('E', true, 'PROCESSING'),
    ];
    expect(() => assertVisaReadyToRun(guests)).toThrow(BusinessRuleError);
    expect(() => assertVisaReadyToRun(guests)).toThrow(
      'còn 4 khách cần visa chưa được bàn giao visa (B, C, D và 1 khách khác)',
    );
  });
});
