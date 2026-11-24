import { describe, it, expect } from 'vitest';
import { checkTransition } from './group-operations.workflow.js';
describe('Group operations responsibility and lifecycle', () => {
  it('only seller submits and only assigned staff accepts', () => {
    expect(() => checkTransition('DRAFT', 'SUBMITTED', true, false, false)).not.toThrow();
    expect(() => checkTransition('DRAFT', 'SUBMITTED', false, true, false)).toThrow();
    expect(() => checkTransition('SUBMITTED', 'ACCEPTED', true, false, false)).toThrow();
    expect(() => checkTransition('SUBMITTED', 'ACCEPTED', false, true, false)).not.toThrow();
  });
  it('requires customer confirmation before processing', () => {
    expect(() => checkTransition('ACCEPTED', 'PROCESSING', false, true, false)).toThrow();
    expect(() => checkTransition('ACCEPTED', 'PROCESSING', false, true, true)).not.toThrow();
  });
  it('closed requests cannot be reopened', () => {
    expect(() => checkTransition('COMPLETED', 'PROCESSING', false, true, true)).toThrow();
    expect(() => checkTransition('CANCELLED', 'SUBMITTED', true, false, true)).toThrow();
  });
});
