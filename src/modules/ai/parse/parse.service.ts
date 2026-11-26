import type { Executor } from '../../../db/database.js';
import { BusinessRuleError } from '../../../shared/errors/index.js';
import type { AiCore } from '../ai-core.js';
import { redact } from '../redact.js';
import { knownProvince } from './known-places.js';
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
      // Địa danh quen thuộc: từ điển cố định thắng model (model từng gán 河內 thành TP.HCM).
      const known = knownProvince(d.mention);
      const hit =
        (known && byName.get(foldName(known))) ||
        (d.province && byName.get(foldName(d.province))) ||
        byName.get(foldName(d.mention));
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
  };
}

export type ParseService = ReturnType<typeof createParseService>;
