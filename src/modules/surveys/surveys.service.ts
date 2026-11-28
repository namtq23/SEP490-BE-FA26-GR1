import type { Kysely, Transaction } from 'kysely';
import type { DB } from '../../db/generated/db.js';
import { AppError } from '../../shared/errors/app-error.js';
import { supplierDocJobs } from '../ai/sources/supplier-doc-jobs.js';
import { surveysRepository } from './surveys.repository.js';

export interface SurveyServiceDeps {
  db: Kysely<DB>;
  runInTx: <T>(actorId: number, fn: (trx: Transaction<DB>) => Promise<T>) => Promise<T>;
}

function fullName(first?: string | null, last?: string | null): string {
  return [last, first].filter(Boolean).join(' ');
}

function toIsoDate(d: Date | string): string {
  if (typeof d === 'string') return d.slice(0, 10);
  return d.toISOString().slice(0, 10);
}

function computeWeightedScore(
  scores: Array<{ criterionId: string; score: number | null; isCustom?: boolean }>,
  criteria: Array<{ id: string | number; weight?: number }>,
): number | null {
  let weighted = 0;
  let totalWeight = 0;
  let unweightedSum = 0;
  let unweightedCount = 0;

  for (const c of criteria) {
    const s = scores.find((x) => String(x.criterionId) === String(c.id))?.score;
    if (s == null) continue;
    const w = c.weight ?? 0;
    if (w > 0) {
      weighted += s * w;
      totalWeight += w;
    } else {
      unweightedSum += s;
      unweightedCount += 1;
    }
  }

  if (totalWeight > 0 && unweightedCount === 0) {
    return Math.round((weighted / totalWeight) * 100) / 100;
  }
  if (totalWeight === 0 && unweightedCount > 0) {
    return Math.round((unweightedSum / unweightedCount) * 100) / 100;
  }
  if (totalWeight > 0 && unweightedCount > 0) {
    const weightedAvg = weighted / totalWeight;
    const combinedAvg =
      (weightedAvg * totalWeight + (unweightedSum / unweightedCount) * (totalWeight * 0.25)) / (totalWeight * 1.25);
    return Math.round(combinedAvg * 100) / 100;
  }
  return null;
}

function verdictOf(score: number): 'recommended' | 'conditional' | 'not_recommended' {
  if (score >= 4) return 'recommended';
  if (score >= 3) return 'conditional';
  return 'not_recommended';
}

export function createSurveysService({ db, runInTx }: SurveyServiceDeps) {
  return {
    listLatestBySupplier: async () => {
      const rows = await surveysRepository.findAllSurveys(db);
      const baseCriteria = await surveysRepository.listCriteria(db);
      const latestMap = new Map<number, (typeof rows)[number]>();
      for (const r of rows) {
        // Phiếu nháp chưa nộp: chưa phải đánh giá chính thức (Kho giá, hồ sơ NCC) — lấy phiếu đã nộp gần nhất.
        if (r.status === 'draft') continue;
        if (!latestMap.has(r.supplierId)) {
          latestMap.set(r.supplierId, r);
        }
      }
      const latestIds = [...latestMap.values()].map((r) => r.id).filter((id): id is number => id !== null);
      const allScores = await surveysRepository.findScoresBySurveyIds(db, latestIds);
      const result: Record<string, { id: string; date: string; score: number | null; verdict: 'recommended' | 'conditional' | 'not_recommended' | null }> = {};

      for (const [supplierId, r] of latestMap.entries()) {
        const scores = allScores.filter((s) => s.surveyId === r.id);
        const customCriteria = scores
          .filter((s) => s.isCustom || !baseCriteria.some((b) => String(b.id) === String(s.criterionId)))
          .map((s, idx) => ({ id: s.criterionId, weight: 0, sortOrder: 100 + idx }));
        const criteria = [...baseCriteria.map((b) => ({ id: String(b.id), weight: b.weight })), ...customCriteria];
        const score = computeWeightedScore(scores, criteria);
        result[String(supplierId)] = {
          id: String(r.id),
          date: toIsoDate(r.surveyDate),
          score,
          verdict: score === null ? null : verdictOf(score),
        };
      }
      return result;
    },

    listCriteria: async () => {
      const rows = await surveysRepository.listCriteria(db);
      return rows.map((r) => ({
        id: String(r.id),
        code: r.code,
        name: r.name,
        detail: r.detail ?? undefined,
        weight: r.weight,
        sortOrder: r.sortOrder,
      }));
    },

    prepare: async (supplierId: number) => {
      const supplier = await surveysRepository.findSupplierById(db, supplierId);
      if (!supplier) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy nhà cung cấp');
      const baseCriteria = await surveysRepository.listCriteria(db);
      const prev = await surveysRepository.findPrevious(db, supplierId, new Date('9999-12-31'));
      const prevScores = prev && prev.id ? await surveysRepository.findScoresBySurveyIds(db, [prev.id]) : [];

      return {
        supplierName: supplier.name,
        criteria: baseCriteria.map((r) => ({
          id: String(r.id),
          code: r.code,
          name: r.name,
          detail: r.detail ?? undefined,
          weight: r.weight,
          sortOrder: r.sortOrder,
        })),
        previous: prev
          ? {
              id: String(prev.id),
              supplierId: String(prev.supplierId),
              surveyDate: toIsoDate(prev.surveyDate),
              surveyorId: String(prev.surveyorId),
              status: prev.status,
              scores: prevScores.map((s) => ({
                criterionId: s.criterionId,
                score: s.score,
                note: s.note ?? undefined,
                criterionName: s.criterionName ?? undefined,
                criterionDetail: s.criterionDetail ?? undefined,
                isCustom: s.isCustom,
              })),
              generalNote: prev.generalNote ?? undefined,
              createdAt: prev.createdAt?.toISOString() ?? new Date().toISOString(),
              updatedAt: prev.updatedAt?.toISOString() ?? new Date().toISOString(),
            }
          : null,
        previousSurveyorName: prev ? fullName(prev.surveyorFirstName, prev.surveyorLastName) || undefined : undefined,
      };
    },

    listBySupplier: async (supplierId: number) => {
      const rows = await surveysRepository.findBySupplier(db, supplierId);
      const baseCriteria = await surveysRepository.listCriteria(db);
      const allScores = await surveysRepository.findScoresBySurveyIds(
        db,
        rows.map((r) => r.id).filter((id): id is number => id !== null),
      );

      const mapped = rows.map((r) => {
        const scores = allScores.filter((s) => s.surveyId === r.id);
        const customCriteria = scores
          .filter((s) => s.isCustom || !baseCriteria.some((b) => String(b.id) === String(s.criterionId)))
          .map((s, idx) => ({ id: s.criterionId, weight: 0, sortOrder: 100 + idx }));
        const criteria = [...baseCriteria.map((b) => ({ id: String(b.id), weight: b.weight })), ...customCriteria];
        const score = computeWeightedScore(scores, criteria);
        return { r, scores, score };
      });

      return mapped.map((item, idx) => {
        const prevItem = mapped.slice(idx + 1).find((p) => p.r.status !== 'draft');
        const delta =
          item.score !== null && prevItem && prevItem.score !== null
            ? Math.round((item.score - prevItem.score) * 100) / 100
            : null;
        return {
          survey: {
            id: String(item.r.id),
            supplierId: String(item.r.supplierId),
            surveyDate: toIsoDate(item.r.surveyDate),
            surveyorId: String(item.r.surveyorId),
            status: item.r.status,
            scores: item.scores.map((s) => ({
              criterionId: s.criterionId,
              score: s.score,
              note: s.note ?? undefined,
              criterionName: s.criterionName ?? undefined,
              criterionDetail: s.criterionDetail ?? undefined,
              isCustom: s.isCustom,
            })),
            generalNote: item.r.generalNote ?? undefined,
            submittedAt: item.r.submittedAt?.toISOString(),
            reviewerId: item.r.reviewerId ? String(item.r.reviewerId) : undefined,
            reviewedAt: item.r.reviewedAt?.toISOString(),
            reviewComment: item.r.reviewComment ?? undefined,
            createdAt: item.r.createdAt?.toISOString() ?? new Date().toISOString(),
            updatedAt: item.r.updatedAt?.toISOString() ?? new Date().toISOString(),
          },
          surveyorName: fullName(item.r.surveyorFirstName, item.r.surveyorLastName),
          score: item.score,
          verdict: item.score === null ? null : verdictOf(item.score),
          delta,
        };
      });
    },

    get: async (id: number) => {
      const survey = await surveysRepository.findById(db, id);
      if (!survey) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy phiếu khảo sát');
      const baseCriteria = await surveysRepository.listCriteria(db);
      const scores = await surveysRepository.findScoresBySurveyIds(db, [id]);
      const prev = await surveysRepository.findPrevious(db, survey.supplierId, survey.surveyDate, id);
      const prevScores = prev && prev.id ? await surveysRepository.findScoresBySurveyIds(db, [prev.id]) : [];

      const baseById = new Map(baseCriteria.map((b) => [String(b.id), b]));
      const criteria =
        scores.length > 0
          ? scores.map((s, idx) => {
              const base = baseById.get(String(s.criterionId));
              if (base && !s.isCustom) {
                return {
                  id: String(base.id),
                  code: base.code,
                  name: base.name,
                  detail: base.detail ?? undefined,
                  weight: base.weight,
                  sortOrder: base.sortOrder,
                };
              }
              return {
                id: s.criterionId,
                code: `CUSTOM_${idx + 1}`,
                name: s.criterionName || 'Tiêu chí tuỳ chọn',
                detail: s.criterionDetail ?? undefined,
                sortOrder: 100 + idx,
                isCustom: true,
              };
            })
          : baseCriteria.map((b) => ({
              id: String(b.id),
              code: b.code,
              name: b.name,
              detail: b.detail ?? undefined,
              weight: b.weight,
              sortOrder: b.sortOrder,
            }));

      return {
        survey: {
          id: String(survey.id),
          supplierId: String(survey.supplierId),
          surveyDate: toIsoDate(survey.surveyDate),
          surveyorId: String(survey.surveyorId),
          status: survey.status,
          scores: scores.map((s) => ({
            criterionId: s.criterionId,
            score: s.score,
            note: s.note ?? undefined,
            criterionName: s.criterionName ?? undefined,
            criterionDetail: s.criterionDetail ?? undefined,
            isCustom: s.isCustom,
          })),
          generalNote: survey.generalNote ?? undefined,
          submittedAt: survey.submittedAt?.toISOString(),
          reviewerId: survey.reviewerId ? String(survey.reviewerId) : undefined,
          reviewedAt: survey.reviewedAt?.toISOString(),
          reviewComment: survey.reviewComment ?? undefined,
          createdAt: survey.createdAt?.toISOString() ?? new Date().toISOString(),
          updatedAt: survey.updatedAt?.toISOString() ?? new Date().toISOString(),
        },
        supplierName: survey.supplierName ?? '',
        criteria,
        previous: prev
          ? {
              id: String(prev.id),
              supplierId: String(prev.supplierId),
              surveyDate: toIsoDate(prev.surveyDate),
              surveyorId: String(prev.surveyorId),
              status: prev.status,
              scores: prevScores.map((s) => ({
                criterionId: s.criterionId,
                score: s.score,
                note: s.note ?? undefined,
                criterionName: s.criterionName ?? undefined,
                criterionDetail: s.criterionDetail ?? undefined,
                isCustom: s.isCustom,
              })),
              generalNote: prev.generalNote ?? undefined,
              createdAt: prev.createdAt?.toISOString() ?? new Date().toISOString(),
              updatedAt: prev.updatedAt?.toISOString() ?? new Date().toISOString(),
            }
          : null,
        surveyorName: fullName(survey.surveyorFirstName, survey.surveyorLastName),
        reviewerName: fullName(survey.reviewerFirstName, survey.reviewerLastName) || undefined,
        previousSurveyorName: prev ? fullName(prev.surveyorFirstName, prev.surveyorLastName) || undefined : undefined,
      };
    },

    create: (
      actorId: number,
      input: {
        supplierId: number;
        surveyDate: string;
        generalNote?: string;
        scores: Array<{
          criterionId: string;
          score: number | null;
          note?: string;
          criterionName?: string;
          criterionDetail?: string;
          isCustom?: boolean;
        }>;
      },
    ) =>
      runInTx(actorId, async (trx) => {
        const created = await surveysRepository.createSurvey(trx, {
          supplierId: input.supplierId,
          surveyDate: new Date(input.surveyDate),
          surveyorId: actorId,
          generalNote: input.generalNote ?? null,
        });
        const savedScores = await surveysRepository.replaceScores(trx, created.id, input.scores);
        return {
          id: String(created.id),
          supplierId: String(created.supplierId),
          surveyDate: toIsoDate(created.surveyDate),
          surveyorId: String(created.surveyorId),
          status: created.status,
          scores: savedScores.map((s) => ({
            criterionId: s.criterionId,
            score: s.score,
            note: s.note ?? undefined,
            criterionName: s.criterionName ?? undefined,
            criterionDetail: s.criterionDetail ?? undefined,
            isCustom: s.isCustom,
          })),
          generalNote: created.generalNote ?? undefined,
          createdAt: created.createdAt.toISOString(),
          updatedAt: created.updatedAt.toISOString(),
        };
      }),

    update: (
      actorId: number,
      id: number,
      input: {
        surveyDate?: string;
        generalNote?: string;
        scores?: Array<{
          criterionId: string;
          score: number | null;
          note?: string;
          criterionName?: string;
          criterionDetail?: string;
          isCustom?: boolean;
        }>;
      },
    ) =>
      runInTx(actorId, async (trx) => {
        const existing = await surveysRepository.findById(db, id);
        if (!existing) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy phiếu khảo sát');

        const updated = await surveysRepository.updateSurvey(trx, id, {
          ...(input.surveyDate ? { surveyDate: new Date(input.surveyDate) } : {}),
          ...(input.generalNote !== undefined ? { generalNote: input.generalNote || null } : {}),
        });
        const savedScores = input.scores
          ? await surveysRepository.replaceScores(trx, id, input.scores)
          : await surveysRepository.findScoresBySurveyIds(db, [id]);
        await supplierDocJobs.survey(trx, id);

        return {
          id: String(updated.id),
          supplierId: String(updated.supplierId),
          surveyDate: toIsoDate(updated.surveyDate),
          surveyorId: String(updated.surveyorId),
          status: updated.status,
          scores: savedScores.map((s) => ({
            criterionId: s.criterionId,
            score: s.score,
            note: s.note ?? undefined,
            criterionName: s.criterionName ?? undefined,
            criterionDetail: s.criterionDetail ?? undefined,
            isCustom: s.isCustom,
          })),
          generalNote: updated.generalNote ?? undefined,
          createdAt: updated.createdAt.toISOString(),
          updatedAt: updated.updatedAt.toISOString(),
        };
      }),

    submit: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        const existing = await surveysRepository.findById(db, id);
        if (!existing) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy phiếu khảo sát');
        if (existing.status !== 'draft') throw new AppError(422, 'VALIDATION_ERROR', 'Phiếu đã nộp');
        const updated = await surveysRepository.updateSurvey(trx, id, {
          status: 'submitted',
          submittedAt: new Date(),
        });
        await supplierDocJobs.survey(trx, id);
        const scores = await surveysRepository.findScoresBySurveyIds(db, [id]);
        return {
          id: String(updated.id),
          supplierId: String(updated.supplierId),
          surveyDate: toIsoDate(updated.surveyDate),
          surveyorId: String(updated.surveyorId),
          status: updated.status,
          scores: scores.map((s) => ({
            criterionId: s.criterionId,
            score: s.score,
            note: s.note ?? undefined,
            criterionName: s.criterionName ?? undefined,
            criterionDetail: s.criterionDetail ?? undefined,
            isCustom: s.isCustom,
          })),
          generalNote: updated.generalNote ?? undefined,
          submittedAt: updated.submittedAt?.toISOString(),
          createdAt: updated.createdAt.toISOString(),
          updatedAt: updated.updatedAt.toISOString(),
        };
      }),

    review: (actorId: number, id: number, comment: string) =>
      runInTx(actorId, async (trx) => {
        const existing = await surveysRepository.findById(db, id);
        if (!existing) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy phiếu khảo sát');
        const updated = await surveysRepository.updateSurvey(trx, id, {
          status: 'reviewed',
          reviewerId: actorId,
          reviewedAt: new Date(),
          reviewComment: comment.trim(),
        });
        await supplierDocJobs.survey(trx, id);
        const scores = await surveysRepository.findScoresBySurveyIds(db, [id]);
        return {
          id: String(updated.id),
          supplierId: String(updated.supplierId),
          surveyDate: toIsoDate(updated.surveyDate),
          surveyorId: String(updated.surveyorId),
          status: updated.status,
          scores: scores.map((s) => ({
            criterionId: s.criterionId,
            score: s.score,
            note: s.note ?? undefined,
            criterionName: s.criterionName ?? undefined,
            criterionDetail: s.criterionDetail ?? undefined,
            isCustom: s.isCustom,
          })),
          generalNote: updated.generalNote ?? undefined,
          submittedAt: updated.submittedAt?.toISOString(),
          reviewerId: updated.reviewerId ? String(updated.reviewerId) : undefined,
          reviewedAt: updated.reviewedAt?.toISOString(),
          reviewComment: updated.reviewComment ?? undefined,
          createdAt: updated.createdAt.toISOString(),
          updatedAt: updated.updatedAt.toISOString(),
        };
      }),
  };
}
