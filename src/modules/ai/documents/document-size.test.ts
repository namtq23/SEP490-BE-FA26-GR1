import { describe, expect, it } from 'vitest';
import { DocumentMarkdownBodySchema, MAX_DOCUMENT_BASE64_CHARS } from '../ai.schemas.js';
import { MAX_DOCUMENT_BYTES } from './document-file.js';

const base64Length = (bytes: number) => Math.ceil(bytes / 3) * 4;

describe('DocumentMarkdownBodySchema size', () => {
  it('accepts a file up to the 30 MB service limit (a 13 MB PDF used to fail with 400)', () => {
    const body = { fileName: 'tour.pdf', contentBase64: 'A'.repeat(base64Length(13_286_631)) };
    expect(DocumentMarkdownBodySchema.safeParse(body).success).toBe(true);
    expect(MAX_DOCUMENT_BASE64_CHARS).toBeGreaterThanOrEqual(base64Length(MAX_DOCUMENT_BYTES));
  });
  it('still rejects a body far above the limit before decoding', () => {
    const body = { fileName: 'big.pdf', contentBase64: 'A'.repeat(MAX_DOCUMENT_BASE64_CHARS + 1) };
    expect(DocumentMarkdownBodySchema.safeParse(body).success).toBe(false);
  });
});
