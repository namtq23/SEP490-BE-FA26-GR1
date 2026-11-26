import type { KnowledgeSource, KnowledgeSources } from '../knowledge.types.js';
import { loadDocument, type LoadedDocument, type PageOcr } from './document-source.js';
import { fileDocRepository as files } from './file-doc.repository.js';
import { noteDocRepository as notes } from './note-doc.repository.js';
import {
  buildFeedbackDoc,
  buildFileDoc,
  buildServiceConditionDoc,
  buildSurveyDoc,
  buildVisaDoc,
  todayIso,
} from './supplier-doc.builder.js';

export interface SupplierSourceDeps {
  /** Tải + đọc file; `ref` = `<loại nguồn>:<id>` để ghi log OCR. */
  load?: (url: string, ref: string) => Promise<LoadedDocument>;
  /** OCR trang scan (BE-AQA-02) — worker truyền vào; không có thì trang scan để lại `pendingOcrPages`. */
  ocr?: (ref: string) => PageOcr;
  today?: () => string;
}

const supplierOf = (r: { supplierId: number; supplierName: string; serviceCategory: string }) => ({
  id: r.supplierId,
  name: r.supplierName,
  serviceCategory: r.serviceCategory,
});

/**
 * 7 loại nguồn của hỏi đáp tài liệu (spec BE-AQA §4, task BE-AQA-01). `build` trả null khi nguồn không còn
 * đủ điều kiện (xoá file, giá ẩn, khảo sát còn nháp…) → indexer xoá đoạn cũ.
 */
export function createSupplierSources(deps: SupplierSourceDeps = {}): KnowledgeSources {
  const load =
    deps.load ?? ((url: string, ref: string) => loadDocument(url, deps.ocr ? { ocr: deps.ocr(ref) } : {}));
  const today = deps.today ?? todayIso;

  const contract: KnowledgeSource = {
    async build(db, id) {
      const c = await files.contract(db, id);
      if (!c?.documentUrl) return null;
      const doc = await load(c.documentUrl, `CONTRACT_DOC:${c.id}`);
      return buildFileDoc({
        kind: 'CONTRACT_DOC',
        title: `HĐ ${c.contractNumber} · ${c.supplierName}`,
        supplier: supplierOf(c),
        url: c.documentUrl,
        validFrom: c.validFrom,
        validTo: c.validTo,
        ids: { contractId: c.id, contractNumber: c.contractNumber },
        ...doc,
        today: today(),
      });
    },
    listIds: (db) => files.contractIds(db),
  };

  const addendum: KnowledgeSource = {
    async build(db, id) {
      const a = await files.addendum(db, id);
      if (!a?.documentUrl) return null;
      const doc = await load(a.documentUrl, `ADDENDUM_DOC:${a.id}`);
      return buildFileDoc({
        kind: 'ADDENDUM_DOC',
        title: `Phụ lục ${a.addendumNumber} · HĐ ${a.contractNumber} · ${a.supplierName}`,
        supplier: supplierOf(a),
        url: a.documentUrl,
        validFrom: a.validFrom,
        validTo: a.validTo,
        ids: {
          addendumId: a.id,
          contractId: a.contractId,
          contractNumber: a.contractNumber,
          superseded: a.supersededBy != null,
        },
        ...doc,
        today: today(),
      });
    },
    listIds: (db) => files.addendumIds(db),
  };

  const priceSheet: KnowledgeSource = {
    async build(db, id) {
      const s = await files.priceSheet(db, id);
      if (!s?.documentUrl || (s.status !== 'APPROVED' && s.status !== 'EXPIRED')) return null;
      const doc = await load(s.documentUrl, `PRICE_SHEET_DOC:${s.id}`);
      const built = buildFileDoc({
        kind: 'PRICE_SHEET_DOC',
        title: `Bảng giá ${s.supplierName} · ${s.seasonName} · v${s.version}`,
        supplier: supplierOf(s),
        url: s.documentUrl,
        validFrom: s.effectiveFrom ?? s.seasonStart,
        validTo: s.effectiveTo ?? s.seasonEnd,
        ids: {
          priceSheetId: s.id,
          seasonId: s.seasonId,
          version: s.version,
          contractId: s.contractId,
          contractNumber: s.contractNumber,
        },
        ...doc,
        today: today(),
      });
      // Bảng giá đã bị bản mới thay: luôn coi là hết hiệu lực.
      if (built && s.status === 'EXPIRED') built.metadata.expired = true;
      return built;
    },
    listIds: (db) => files.priceSheetIds(db),
  };

  const serviceCondition: KnowledgeSource = {
    async build(db, id) {
      const p = await notes.servicePrice(db, id);
      if (!p) return null;
      return buildServiceConditionDoc({ ...p, supplier: supplierOf(p), today: today() });
    },
    listIds: (db) => notes.servicePriceIds(db),
  };

  const survey: KnowledgeSource = {
    async build(db, id) {
      const s = await notes.survey(db, id);
      if (!s) return null;
      const scores = await notes.surveyScores(db, id);
      return buildSurveyDoc({ ...s, supplier: supplierOf(s), scores });
    },
    listIds: (db) => notes.surveyIds(db),
  };

  const feedback: KnowledgeSource = {
    async build(db, id) {
      const f = await notes.feedback(db, id);
      if (!f) return null;
      const supplierIds = await notes.quotationSupplierIds(db, f.quotationId);
      return buildFeedbackDoc({ ...f, createdAt: f.importedAt, supplierIds });
    },
    listIds: (db) => notes.feedbackIds(db),
  };

  const visa: KnowledgeSource = {
    async build(db, id) {
      const v = await notes.visa(db, id);
      if (!v) return null;
      const exemptions = v.countryId ? await notes.exemptions(db, v.countryId) : [];
      return buildVisaDoc({ ...v, supplier: supplierOf(v), exemptions });
    },
    listIds: (db) => notes.visaIds(db),
  };

  return {
    CONTRACT_DOC: contract,
    ADDENDUM_DOC: addendum,
    PRICE_SHEET_DOC: priceSheet,
    SERVICE_CONDITION: serviceCondition,
    SURVEY_NOTE: survey,
    FEEDBACK_COMMENT: feedback,
    VISA_NOTE: visa,
  };
}
