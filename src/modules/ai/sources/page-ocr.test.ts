import { describe, expect, it, vi } from 'vitest';
import { OCR_SYSTEM_PROMPT } from '../documents/document-markdown.service.js';
import { createPageOcr } from './page-ocr.js';

describe('OCR trang scan (BE-AQA-02)', () => {
  it('gọi model đọc ảnh qua callModel: feature AQA_OCR, không gắn người dùng, ghi ref nguồn + trang', async () => {
    const callModel = vi.fn(async () => ({ markdown: '# Phụ lục 2\nGala dinner 24/12' }));
    const ocr = createPageOcr({
      core: { callModel: callModel as never },
      visionModel: 'vision-x',
      maxPages: 15,
      ref: 'CONTRACT_DOC:14',
    });
    await expect(ocr.read('data:image/png;base64,AAA', 3)).resolves.toBe('# Phụ lục 2\nGala dinner 24/12');
    expect(callModel).toHaveBeenCalledWith(
      expect.objectContaining({
        feature: 'AQA_OCR',
        userId: null,
        model: 'vision-x',
        requestRef: 'CONTRACT_DOC:14:page-3',
        system: OCR_SYSTEM_PROMPT,
        images: ['data:image/png;base64,AAA'],
      }),
    );
    expect(ocr.maxPages).toBe(15);
  });

  it('lỗi OCR được ghi log cảnh báo', () => {
    const warn = vi.fn();
    const ocr = createPageOcr({
      core: { callModel: vi.fn() as never },
      visionModel: 'v',
      maxPages: 1,
      logger: { warn },
    });
    ocr.onError!(2, new Error('Đã dùng hết hạn mức AI hôm nay'));
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ page: 2, err: 'Đã dùng hết hạn mức AI hôm nay' }),
      'AI OCR page failed',
    );
  });
});
