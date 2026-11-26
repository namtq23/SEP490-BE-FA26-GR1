import type { Executor } from '../../../db/database.js';
import { BusinessRuleError } from '../../../shared/errors/index.js';
import type { AiCore } from '../ai-core.js';
import { redact } from '../redact.js';
import { decodePdf, readPdf } from './pdf-reader.js';
import { buildDraft, type MappedRefs } from './parse-draft.js';
import { parseMappingRepository, type ParseMappingRepository } from './parse-mapping.repository.js';
import {
  extractionSchema,
  PARSE_SYSTEM_PROMPT,
  parseUserPrompt,
  type TourRequestExtraction,
} from './extraction.schema.js';

export const MIN_TEXT_CHARS = 20;
/** Thay cho văn bản khi PDF chỉ có ảnh: model đọc chữ trong ảnh đính kèm. */
const IMAGE_ONLY_TEXT = '(PDF scan: không có chữ, hãy đọc yêu cầu trong các ảnh trang PDF đính kèm.)';
const visible = (s: string) => s.replace(/\s/g, '').length;
/** "1–3, 5" cho danh sách trang tăng dần. */
function pages(list: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < list.length; i++) {
    let j = i;
    while (j + 1 < list.length && list[j + 1] === list[j]! + 1) j++;
    out.push(j > i ? `${list[i]}–${list[j]}` : String(list[i]));
    i = j;
  }
  return out.join(', ');
}

const pad = (n: number) => String(n).padStart(2, '0');
const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const foldName = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/^(tp\.?|thanh pho|tinh)\s+/, '')
    .trim();

/** Khôi phục giá trị đã che trong mọi chuỗi của kết quả (đoạn trích trả về cho saler). */
function restoreDeep<T>(value: T, restore: (s: string) => string): T {
  if (typeof value === 'string') return restore(value) as T;
  if (Array.isArray(value)) return value.map((v) => restoreDeep(v, restore)) as T;
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, restoreDeep(v, restore)])) as T;
  return value;
}

/**
 * BE-AIR-04 — tách yêu cầu tour từ văn bản tự do (spec BE-AIR §6.1). Che dữ liệu cá nhân → model
 * (Structured Outputs) → khôi phục đoạn trích → map đối tác/tỉnh/phân khúc/hạng sao bằng SQL → draft + cảnh báo.
 * Không ghi DB (ngoài ai_call_log).
 */
export function createParseService(deps: {
  db: Executor;
  core: Pick<AiCore, 'assertEnabled' | 'callModel'>;
  maxChars: number;
  repo?: ParseMappingRepository;
  today?: () => string;
  /** Test thay bộ đọc PDF. */
  readPdf?: typeof readPdf;
}) {
  const repo = deps.repo ?? parseMappingRepository;
  const today = deps.today ?? todayLocal;

  async function map(
    x: TourRequestExtraction,
    partnerAgentId: number | null,
    provinces: { id: number; name: string }[],
  ) {
    const byName = new Map(provinces.map((p) => [foldName(p.name), p]));
    const partnerCandidates = partnerAgentId
      ? [await repo.partnerById(deps.db, partnerAgentId)].filter((p) => !!p)
      : x.partner.nameMention
        ? await repo.partnersByMention(deps.db, x.partner.nameMention)
        : [];
    if (partnerAgentId && !partnerCandidates.length) throw new BusinessRuleError('Đối tác không tồn tại.');
    const areas = x.destinations.map((d) => {
      const hit = (d.province && byName.get(foldName(d.province))) || byName.get(foldName(d.mention));
      return { mention: d.mention, administrativeAreaId: hit?.id ?? null, name: hit?.name ?? null };
    });
    const market = x.market && /^[A-Za-z]{2}$/.test(x.market) ? x.market.toUpperCase() : null;
    const segment = market ? await repo.segmentByCountry(deps.db, market) : undefined;
    const tier = x.hotelStars ? await repo.starTierByStars(deps.db, x.hotelStars) : undefined;
    const mapped: MappedRefs = {
      partnerCandidates,
      areas,
      marketSegmentId: segment?.id ?? null,
      starTierId: tier?.id ?? null,
    };
    return mapped;
  }

  /** Che dữ liệu → model (kèm ảnh trang PDF nếu có) → khôi phục đoạn trích → map id → draft + cảnh báo. */
  async function run(
    userId: number,
    text: string,
    images: string[],
    partnerAgentId: number | null,
    ref: string,
  ) {
    const provinces = await repo.provinces(deps.db);
    const masked = redact(text);
    const raw = await deps.core.callModel({
      feature: 'AIR_PARSE',
      userId,
      requestRef: ref,
      system: PARSE_SYSTEM_PROMPT,
      user: parseUserPrompt(masked.text || IMAGE_ONLY_TEXT, today()),
      schemaName: 'TourRequestExtraction',
      schema: extractionSchema(provinces.map((p) => p.name)),
      ...(images.length ? { images } : {}),
    });
    const extraction = restoreDeep(raw, masked.restore);
    const mapped = await map(extraction, partnerAgentId, provinces);
    const { draft, warnings } = buildDraft(extraction, mapped, today());
    return { extraction, mapped, draft, warnings };
  }

  return {
    async parse(userId: number, body: { text: string; partnerAgentId?: number | null }) {
      deps.core.assertEnabled();
      const text = body.text.trim();
      if (text.length < MIN_TEXT_CHARS || text.length > deps.maxChars)
        throw new BusinessRuleError(`Văn bản yêu cầu cần ${MIN_TEXT_CHARS}–${deps.maxChars} ký tự`);
      return run(userId, text, [], body.partnerAgentId ?? null, 'tour_request:parse');
    },

    /**
     * Tách yêu cầu từ file PDF đối tác gửi: chữ của các trang có chữ; PDF scan thì ảnh vài trang đầu.
     * Trả thêm `text` (lưu làm sourceText) và `source` (trang đã đọc) để saler biết AI dựa vào đâu.
     */
    async parseFile(
      userId: number,
      body: { fileName: string; contentBase64: string; partnerAgentId?: number | null },
    ) {
      deps.core.assertEnabled();
      const pdf = await (deps.readPdf ?? readPdf)(decodePdf(body.contentBase64), deps.maxChars);
      if (visible(pdf.text) < MIN_TEXT_CHARS && !pdf.images.length)
        throw new BusinessRuleError('Không đọc được chữ trong PDF. Hãy mở file, copy nội dung rồi dán vào.');
      const result = await run(
        userId,
        pdf.text,
        pdf.images,
        body.partnerAgentId ?? null,
        'tour_request:parse-file',
      );
      const skipped = pdf.imageOnlyPages.filter((p) => !pdf.imagePages.includes(p));
      const notes: string[] = [];
      if (pdf.imagePages.length)
        notes.push(`Đọc chữ từ ảnh trang ${pages(pdf.imagePages)}: kiểm kỹ số liệu.`);
      if (skipped.length) notes.push(`Bỏ qua ${skipped.length} trang chỉ có ảnh (trang ${pages(skipped)}).`);
      if (pdf.truncated) notes.push(`PDF dài: chỉ đọc ${deps.maxChars} ký tự đầu.`);
      const text =
        pdf.text ||
        `[PDF ${body.fileName}] đọc từ ảnh trang ${pages(pdf.imagePages)}`.slice(0, deps.maxChars);
      return {
        ...result,
        warnings: [...notes, ...result.warnings],
        text,
        source: {
          fileName: body.fileName,
          pages: pdf.pages,
          textPages: pdf.textPages,
          imagePages: pdf.imagePages,
          skippedPages: skipped,
          truncated: pdf.truncated,
        },
      };
    },
  };
}

export type ParseService = ReturnType<typeof createParseService>;
