import type { Executor } from '../../../db/database.js';
import type { TxRunner } from '../../../db/transaction.js';
import { BusinessRuleError, NotFoundError } from '../../../shared/errors/index.js';
import { pricesRepository } from '../../prices/prices.repository.js';
import { repositoryCategories } from '../../prices/repository-scope.js';
import type { AiCore } from '../ai-core.js';
import { aiConversationRepository as conversations } from '../ai-conversation.repository.js';
import type { KnowledgeService } from '../knowledge.service.js';
import { redact } from '../redact.js';
import { questionDate } from './ask-date.js';
import { retrieve } from './ask-retrieval.js';
import * as P from './ask-prompts.js';
import { resolveScope, suggestContact, type AskScopeInput } from './ask-scope.js';
import { askScopeRepository } from './ask-scope.repository.js';
import * as Src from './ask-sources.js';
import { stripInvalidMarkers, unverifiedAmounts, verifyCitations } from './citation-guard.js';
import { loadPriceFacts } from './price-facts.js';

export interface AskInput {
  question: string;
  conversationId?: number | null;
  scope?: AskScopeInput | null;
}

export interface Asker {
  id: number;
  /** Có quyền xem báo cáo phản hồi khách (quotation.view/manage) → tìm được FEEDBACK_COMMENT. */
  canSeeFeedback: boolean;
}

export interface AskDeps {
  db: Executor;
  runInTx: TxRunner;
  core: Pick<AiCore, 'assertEnabled' | 'callModel'>;
  knowledge: Pick<KnowledgeService, 'search'>;
  /** Loại dịch vụ người hỏi được xem (null = mọi loại). Mặc định theo vai trò/bộ phận như Kho giá. */
  categoriesOf?: (userId: number) => Promise<string[] | null>;
  priceFacts?: typeof loadPriceFacts;
  today?: () => string;
}

const TOP_K = 8;

/** BE-AQA-04 — POST /ai/ask (spec BE-AQA §5): phạm vi → viết lại → tìm lai + Kho giá → trả lời → lưu. */
export function createAskService(deps: AskDeps) {
  const { db } = deps;
  const categoriesOf =
    deps.categoriesOf ??
    (async (userId: number) => repositoryCategories(await pricesRepository.repositoryAccess(db, userId)));
  const priceFacts = deps.priceFacts ?? loadPriceFacts;
  const today = deps.today ?? (() => new Date().toISOString().slice(0, 10));

  async function rewrite(userId: number, question: string, history: { question: string; answer: string }[]) {
    const prior = history.map((h) => `Hỏi: ${h.question}\nĐáp: ${h.answer}`).join('\n\n');
    const text = redact(`${prior ? `Hội thoại trước:\n${prior}\n\n` : ''}Câu hỏi mới: ${question}`).text;
    return deps.core.callModel({
      feature: 'AQA_ASK',
      userId,
      requestRef: 'ask:rewrite',
      system: P.REWRITE_SYSTEM_PROMPT,
      user: `Hôm nay: ${today()}\n\n${text}`,
      schemaName: 'AskRewrite',
      schema: P.RewriteSchema,
    });
  }

  async function ask(user: Asker, input: AskInput) {
    deps.core.assertEnabled();
    const question = input.question.trim();
    if (question.length < 3 || question.length > 1000)
      throw new BusinessRuleError('Câu hỏi cần 3–1000 ký tự');

    const existing = input.conversationId
      ? await conversations.findOwned(db, input.conversationId, user.id)
      : null;
    if (input.conversationId && !existing) throw new NotFoundError('hội thoại', input.conversationId);
    const scopeInput = (input.scope ?? existing?.scope ?? {}) as AskScopeInput;
    const scope = await resolveScope(db, scopeInput);
    const history = existing ? await conversations.recentMessages(db, existing.id) : [];
    const rw = await rewrite(user.id, question, history);

    let result: Omit<AskResult, 'conversationId' | 'messageId'>;
    if (rw.intent === 'OUT_OF_SCOPE') {
      result = {
        intent: rw.intent,
        answer: P.OUT_OF_SCOPE_ANSWER,
        notFound: false,
        confidence: null,
        citations: [],
        warnings: [],
        followUps: [],
        suggestContact: null,
        searched: { chunks: 0, sources: {} },
      };
    } else {
      result = await answer(user, rw, scope, [question, ...history.map((h) => h.question)].join('\n'));
    }

    const saved = await deps.runInTx(user.id, async (trx) => {
      const conv =
        existing ?? (await conversations.create(trx, { userId: user.id, scope: { ...scopeInput } }));
      const msg = await conversations.insertMessage(trx, {
        conversationId: conv.id,
        question,
        intent: result.intent,
        answer: result.answer,
        notFound: result.notFound,
        citations: result.citations,
        confidence: result.confidence,
      });
      return { conversationId: conv.id, messageId: msg.id };
    });
    return { ...saved, ...result };
  }

  async function answer(
    user: Asker,
    rw: P.Rewrite,
    scope: Awaited<ReturnType<typeof resolveScope>>,
    /** Câu người dùng gõ (kèm câu hỏi trước trong hội thoại): kiểm ngày có ghi năm không — không tin model. */
    asked: string,
  ) {
    const intent = rw.intent as Exclude<P.AskIntent, 'OUT_OF_SCOPE'>;
    const categories = await categoriesOf(user.id);
    let supplierIds = scope.supplierIds;
    if (!supplierIds.length && rw.supplierNames.length)
      supplierIds = (await askScopeRepository.suppliersByName(db, rw.supplierNames)).map((s) => s.id);
    // Ngày trong câu hỏi thắng ngày của phạm vi (ngày đi báo giá); thiếu năm thì lấy năm theo chuyến đi.
    const date =
      questionDate(rw.date, !!rw.date && asked.includes(rw.date.slice(0, 4)), scope.date) ?? scope.date;
    const sourceTypes = Src.SOURCES_BY_INTENT[intent].filter(
      (t) => t !== 'FEEDBACK_COMMENT' || user.canSeeFeedback,
    );

    const search = (validOn: string | null) =>
      deps.knowledge.search({
        query: rw.question,
        sourceTypes,
        // Nhiều NCC: lấy rộng rồi chia đều theo NCC, kẻo một NCC chiếm hết TOP_K đoạn.
        k: supplierIds.length > 1 ? TOP_K * 3 : TOP_K,
        userId: user.id,
        requestRef: 'ask:search',
        serviceCategories: categories,
        ...(supplierIds.length
          ? { anyMetadata: supplierIds.flatMap((id) => [{ supplierId: id }, { supplierIds: [id] }]) }
          : {}),
        ...(scope.includeExpired
          ? {}
          : { excludeMetadata: { expired: true }, ...(validOn ? { validOn } : {}) }),
      });
    const { hits, outside } = await retrieve({
      search,
      date,
      supplierIds,
      includeExpired: scope.includeExpired,
      k: TOP_K,
    });
    const tools =
      intent === 'PRICE_FACT'
        ? await priceFacts(db, {
            supplierIds,
            categories,
            date: date ?? today(),
            marketSegmentId: scope.marketSegmentId,
          })
        : [];
    const sources = Src.numberSources(hits, tools).map((s) =>
      s.chunkId !== null && outside.has(s.chunkId) ? { ...s, outsideDate: true } : s,
    );
    const searched = { chunks: hits.length, sources: Src.countBySource(sources) };
    const notFound = async () => {
      const [contact, suppliers] = await Promise.all([
        suggestContact(db, supplierIds),
        askScopeRepository.suppliers(db, supplierIds.slice(0, 3)),
      ]);
      return {
        intent: rw.intent,
        answer: P.notFoundAnswer(
          suppliers.map((s) => s.name),
          contact?.departmentName ?? null,
        ),
        notFound: true,
        confidence: null,
        citations: [],
        warnings: [],
        followUps: [],
        searched,
        suggestContact: contact,
      };
    };
    if (!sources.length) return notFound();

    const out = await deps.core.callModel({
      feature: 'AQA_ASK',
      userId: user.id,
      requestRef: 'ask:answer',
      system: P.ANSWER_SYSTEM_PROMPT,
      user: `NGUỒN:\n\n${Src.formatSources(sources)}\n\n---\nNgày sử dụng: ${date ?? 'không nêu'}\nCâu hỏi: ${redact(rw.question).text}`,
      schemaName: 'AskAnswer',
      schema: P.AnswerSchema,
    });
    // Hậu kiểm (BE-AQA-05): bỏ trích dẫn sai nguồn/sai câu trích; hết trích dẫn hợp lệ → notFound.
    const citations = verifyCitations(Src.attachCitations(out, sources), sources);
    if (out.notFound || !citations.length) return notFound();
    const text = stripInvalidMarkers(out.answer, citations);
    const warnings = [
      ...(supplierIds.length > 1 || !supplierIds.length ? ['mayBeIncomplete'] : []),
      ...(unverifiedAmounts(text, sources).length ? ['unverifiedNumbers'] : []),
      ...(citations.some((c) => sources.find((s) => s.n === c.n)?.outsideDate) ? ['outsideValidity'] : []),
    ];
    return {
      intent: rw.intent,
      answer: text,
      notFound: false,
      confidence: Math.max(0, Math.min(1, Math.round(out.confidence * 1000) / 1000)),
      citations,
      warnings,
      followUps: out.followUps.slice(0, 2),
      suggestContact: null,
      searched,
    };
  }

  return { ask };
}

export interface AskResult {
  conversationId: number;
  messageId: number;
  intent: P.AskIntent;
  answer: string;
  notFound: boolean;
  confidence: number | null;
  citations: Src.AskCitation[];
  warnings: string[];
  followUps: string[];
  suggestContact: { departmentCode: string; departmentName: string } | null;
  searched: { chunks: number; sources: Record<string, number> };
}

export type AskService = ReturnType<typeof createAskService>;
