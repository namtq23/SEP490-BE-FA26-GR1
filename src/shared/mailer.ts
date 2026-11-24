import { createTransport, type Transporter } from 'nodemailer';
import type { Logger } from 'pino';
import type { Env } from '../config/env.js';

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  /** Bản text thuần cho email client không đọc HTML. */
  text?: string;
  cc?: string[];
  /** Người nhận bấm "Trả lời" sẽ gửi về địa chỉ này (vd email của Sale). */
  replyTo?: string;
}

type SmtpEnv = Pick<Env, 'SMTP_HOST' | 'SMTP_PORT' | 'SMTP_USER' | 'SMTP_PASS' | 'SMTP_FROM'>;

export interface Mailer {
  /** Trả true khi đã gửi; false khi SMTP chưa cấu hình. Ném lỗi nếu SMTP gửi thất bại. */
  send(msg: MailMessage): Promise<boolean>;
}

export function createMailer(env: SmtpEnv, logger: Logger): Mailer {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } = env;

  const transporter: Transporter | undefined =
    SMTP_HOST && SMTP_USER && SMTP_PASS
      ? createTransport({
          host: SMTP_HOST,
          port: SMTP_PORT,
          secure: SMTP_PORT === 465,
          auth: { user: SMTP_USER, pass: SMTP_PASS },
        })
      : undefined;

  return {
    async send({ to, subject, html, text, cc, replyTo }) {
      if (!transporter) {
        logger.warn('SMTP chưa được cấu hình — bỏ qua gửi email');
        return false;
      }
      await transporter.sendMail({
        from: SMTP_FROM || SMTP_USER,
        to,
        subject,
        html,
        ...(text ? { text } : {}),
        ...(cc?.length ? { cc } : {}),
        ...(replyTo ? { replyTo } : {}),
      });
      return true;
    },
  };
}
