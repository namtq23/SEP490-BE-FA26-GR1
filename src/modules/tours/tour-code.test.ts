import { describe, expect, it } from 'vitest';
import { copyName, nextCopyNumber, rootCode, tourCode } from './tour-code.js';

describe('tour codes', () => {
  it('pads ids to at least four digits without truncating larger ids', () => {
    expect(tourCode(7)).toBe('TM-0007');
    expect(tourCode(131)).toBe('TM-0131');
    expect(tourCode(123456)).toBe('TM-123456');
  });
  it('numbers copies flat under the first original', () => {
    expect(rootCode('TM-0131')).toBe('TM-0131');
    expect(rootCode('TM-0131-BS2')).toBe('TM-0131');
    expect(nextCopyNumber('TM-0131', [])).toBe(1);
    expect(nextCopyNumber('TM-0131', ['TM-0131-BS1', 'TM-0131-BS3', 'TM-01310-BS9', 'TM-0131-BSx'])).toBe(4);
  });
});

describe('copy names', () => {
  it('appends a numbered suffix and replaces an older one', () => {
    expect(copyName('Huế 3N2Đ', 1)).toBe('Huế 3N2Đ – Bản sao 1');
    expect(copyName('Huế 3N2Đ – Bản sao 1', 2)).toBe('Huế 3N2Đ – Bản sao 2');
    expect(copyName('Huế 3N2Đ (bản sao) (bản sao)', 3)).toBe('Huế 3N2Đ – Bản sao 3');
  });
  it('stays within 255 characters', () => {
    const name = copyName('x'.repeat(300), 12);
    expect(name).toHaveLength(255);
    expect(name.endsWith(' – Bản sao 12')).toBe(true);
  });
});
