import { describe, expect, it } from 'vitest';
import { focFor } from './tour-price-estimate.service.js';

describe('tour price estimate', () => {
  it('gives 1 FOC per 15 paying guests', () => {
    expect([1, 14, 15, 29, 30, 45].map(focFor)).toEqual([0, 0, 1, 1, 2, 3]);
  });
});
