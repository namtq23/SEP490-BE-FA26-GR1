import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
import type { Mailer } from '../../shared/mailer.js';
import { assertQuotationManager } from './quotation-access.js';
import { requireQuotation, type QuotationRepos } from './quotation-detail.js';
import { renderQuotationEmail, type EmailLanguage, type QuotationEmailSnapshot } from './quotation-email.js';
import type { QuotationEmailLogRow, QuotationEmailRepository } from './quotation-email.repository.js';
import type { QuotationEmailLogDto, SendQuotationEmailBody } from './quotation-email.schemas.js';
import { sendQuotationInTx } from './quotation-send.js';

/** Trạng thái chưa gửi: gửi email lần đầu sẽ chạy luôn bước "gửi" (khoá phiên bản, lưu bản gửi khách). */
const UNSENT = new Set(['DRAFT', 'READY']);

export interface QuotationEmailServiceDeps extends QuotationRepos {
  db: Executor;
  runInTx: TxRunner;
  mailer: Mailer;
  emails: QuotationEmailRepository;
  smtpConfigured: boolean;
}

export function toEmailLog(r: QuotationEmailLogRow): QuotationEmailLogDto {
  return {
    id: r.id,
    quotationId: r.quotationId,
    sentBy: r.sentBy,
    // Họ tên kiểu Việt: họ · đệm · tên (như createdByName ở lịch sử phiên bản).
    sentByName: [r.lastName, r.middleName, r.firstName].filter(Boolean).join(' '),
    toEmail: r.toEmail,
    ccEmails: r.ccEmails,
    subject: r.subject,
    language: r.language as EmailLanguage,
    message: r.message,
    markedSent: r.markedSent,
    sentAt: new Date(r.sentAt).toISOString(),
  };
}

export function createQuotationEmailService(deps: QuotationEmailServiceDeps) {
  const { db, runInTx, mailer, emails } = deps;
  const repos: QuotationRepos = { quotations: deps.quotations, items: deps.items };

  return {
    /** Xem trước email + người nhận mặc định. Báo giá chưa gửi dùng bản xem trước của export_snapshot. */
    async preview(id: number, language: EmailLanguage) {
      const q = await requireQuotation(db, repos, id);
      const stored = await deps.quotations.findExportSnapshot(db, id);
      const snapshot = (
        stored?.sentAt ? stored.exportSnapshot : await deps.quotations.previewSnapshot(db, id)
      ) as QuotationEmailSnapshot | null;
      if (!snapshot) throw new NotFoundError('bản gửi khách của báo giá', id);
      const partner = await emails.recipient(db, q.partnerAgentId);
      const mail = renderQuotationEmail({ snapshot, language, contactName: partner?.contactName });
      return {
        to: partner?.email?.trim() || null,
        contactName: partner?.contactName ?? null,
        partnerName: partner?.name ?? q.partnerName,
        ...mail,
        smtpConfigured: deps.smtpConfigured,
      };
    },

    /**
     * Gửi email báo giá. Chưa gửi → chạy bước gửi (Đã gửi) rồi gửi email; đã gửi → gửi lại, không đổi trạng thái.
     * Tất cả trong một transaction: SMTP lỗi hoặc chưa cấu hình thì rollback, báo giá không bị đánh dấu Đã gửi.
     */
    send: (actorId: number, id: number, body: SendQuotationEmailBody) =>
      runInTx(actorId, async (trx) => {
        const q = await requireQuotation(trx, repos, id);
        await assertQuotationManager(trx, q, actorId);
        if (q.archivedAt || q.status === 'CANCELLED')
          throw new BusinessRuleError('Báo giá đã huỷ hoặc đã lưu trữ: không gửi email.');
        const firstSend = UNSENT.has(q.status);
        if (firstSend) await sendQuotationInTx(trx, repos, id);

        const snapshot = (await deps.quotations.findExportSnapshot(trx, id))?.exportSnapshot as
          QuotationEmailSnapshot | null | undefined;
        if (!snapshot) throw new BusinessRuleError('Báo giá chưa có bản gửi khách để gửi email.');
        const partner = await emails.recipient(trx, q.partnerAgentId);
        const sellerEmail = await emails.senderEmail(trx, actorId);
        const mail = renderQuotationEmail({
          snapshot,
          language: body.language,
          contactName: partner?.contactName,
          message: body.message,
          sellerEmail,
        });
        const subject = body.subject ?? mail.subject;
        const cc = [...new Set(body.cc.map((c) => c.trim()))].filter((c) => c && c !== body.to);
        const logId = await emails.insert(trx, {
          quotationId: id,
          sentBy: actorId,
          toEmail: body.to,
          ccEmails: cc,
          subject,
          language: body.language,
          message: body.message || null,
          markedSent: firstSend,
        });

        // Gửi SMTP sau cùng: mọi bước ghi DB đã chạy được, lỗi ở đây sẽ rollback tất cả.
        let delivered: boolean;
        try {
          delivered = await mailer.send({
            to: body.to,
            cc,
            ...(sellerEmail ? { replyTo: sellerEmail } : {}),
            subject,
            html: mail.html,
            text: mail.text,
          });
        } catch (err) {
          throw new BusinessRuleError(
            `Không gửi được email: ${err instanceof Error ? err.message : String(err)}. Báo giá chưa bị đánh dấu đã gửi.`,
          );
        }
        if (!delivered)
          throw new BusinessRuleError(
            'Máy chủ chưa cấu hình gửi email (SMTP). Hãy báo quản trị viên, hoặc gửi ngoài hệ thống rồi bấm "Đánh dấu đã gửi".',
          );
        const [row] = await emails.list(trx, id, logId);
        return toEmailLog(row!);
      }),

    async history(id: number) {
      await requireQuotation(db, repos, id);
      return (await emails.list(db, id)).map(toEmailLog);
    },
  };
}

export type QuotationEmailService = ReturnType<typeof createQuotationEmailService>;
