import { describe, it, expect } from 'vitest';
import { validateIntakeFile } from './group-intake.service.js';
describe('Group intake attachments', () => {
  it('hashes original bytes and sets server controlled MIME', () => {
    const file = validateIntakeFile('Partner.PDF', Buffer.from('%PDF-1.7\nTest').toString('base64'));
    expect(file.mimeType).toBe('application/pdf');
    expect(file.sha256).toHaveLength(64);
  });
  it('rejects disguised executables, invalid base64 and oversized files', () => {
    expect(() => validateIntakeFile('test.pdf', Buffer.from('MZ executable').toString('base64'))).toThrow();
    expect(() => validateIntakeFile('test.html', Buffer.from('<script>').toString('base64'))).toThrow();
    expect(() => validateIntakeFile('test.txt', 'bad!')).toThrow();
    expect(() => validateIntakeFile('test.txt', Buffer.alloc(5242881, 65).toString('base64'))).toThrow();
  });
});
