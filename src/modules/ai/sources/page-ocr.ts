import type { Logger } from 'pino';
import type { AiCore } from '../ai-core.js';
import { OCR_SYSTEM_PROMPT, OcrSchema } from '../documents/document-markdown.service.js';
import type { PageOcr } from './document-source.js';

/**
 * BE-AQA-02 — OCR trang scan của HĐ / phụ lục / bảng giá khi nhúng (quyết định BE-AQA Q1: model có thị giác của
 * OpenAI, chỉ cho trang không trích được chữ). Chạy trong worker nên không có người dùng (`userId` null); mọi lời
 * gọi vẫn qua callModel: kiểm ngân sách token, ghi ai_call_log feature AQA_OCR.
 */
export function createPageOcr(deps: {
  core: Pick<AiCore, 'callModel'>;
  visionModel: string;
  maxPages: number;
  logger?: Pick<Logger, 'warn'>;
  /** Gắn vào requestRef, vd `CONTRACT_DOC:14`. */
  ref?: string;
}): PageOcr {
  return {
    maxPages: deps.maxPages,
    async read(image, page) {
      const out = await deps.core.callModel({
        feature: 'AQA_OCR',
        userId: null,
        requestRef: `${deps.ref ?? 'doc'}:page-${page}`.slice(0, 60),
        model: deps.visionModel,
        system: OCR_SYSTEM_PROMPT,
        user: `Trang ${page} của tài liệu nhà cung cấp. Chép chữ trong ảnh thành Markdown.`,
        schemaName: 'PageMarkdown',
        schema: OcrSchema,
        images: [image],
      });
      return out.markdown;
    },
    onError(page, err) {
      deps.logger?.warn(
        { page, ref: deps.ref, err: err instanceof Error ? err.message : String(err) },
        'AI OCR page failed',
      );
    },
  };
}
