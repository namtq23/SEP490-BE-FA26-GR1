import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BusinessRuleError } from '../../shared/errors/index.js';
import { createQuotationEmailService, type QuotationEmailServiceDeps } from './quotation-email.service.js';

vi.mock('./quotation-send.js', () => ({ sendQuotationInTx: vi.fn() }));
// Người gửi (3) đang phụ trách mã khách của báo giá.
vi.mock('../partners/partner-owner.repository.js', () => ({
  partnerOwnerRepository: { ownerOfQuotation: vi.fn().mockResolvedValue(3) },
}));
const { sendQuotationInTx } = await import('./quotation-send.js');
const sale = { id: 3, canSendDirect: true };

const snapshot = {
  quotationNumber: 'BG-1',
  version: 1,
  tourName: 'Huế 3N2Đ',
  partner: 'Happy Travel',
  seller: 'Trần Thu Hà',
  currency: 'USD',
  startDate: '2026-12-10',
  endDate: '2026-12-12',
  validUntil: null,
  payingGuests: 20,
  focGuests: 0,
  pricePerPerson: 100,
  total: 2000,
};
const logRow = {
  id: 9,
  quotationId: 5,
  sentBy: 3,
  firstName: 'Hà',
  middleName: 'Thu',
  lastName: 'Trần',
  toEmail: 'agent@example.com',
  ccEmails: [],
  subject: 's',
  language: 'vi',
  message: null,
  markedSent: true,
  sentAt: new Date('2026-11-24T01:02:03Z'),
};

function setup(status: string, delivered: boolean | Error = true) {
  const header = {
    id: 5,
    status,
    partnerAgentId: 1,
    partnerName: 'Happy Travel',
    createdBy: 3,
    archivedAt: null,
  };
  const send = vi.fn(async () => {
    if (delivered instanceof Error) throw delivered;
    return delivered;
  });
  const insert = vi.fn(async () => 9);
  const deps = {
    db: {},
    runInTx: (_actor: number, fn: (trx: unknown) => unknown) => fn({}),
    quotations: {
      findById: async () => header,
      findExportSnapshot: async () => ({ exportSnapshot: snapshot, sentAt: new Date() }),
    },
    items: {},
    mailer: { send },
    smtpConfigured: true,
    itemCategories: async () => new Map(),
    previewPaxTiers: async () => null,
    emails: {
      recipient: async () => ({ name: 'Happy Travel', contactName: 'Anh Lâm', email: 'agent@example.com' }),
      senderEmail: async () => 'sale01@bbk.local',
      insert,
      list: async () => [logRow],
    },
  } as unknown as QuotationEmailServiceDeps;
  return { service: createQuotationEmailService(deps), send, insert };
}

const body = {
  to: 'agent@example.com',
  cc: ['boss@example.com', 'agent@example.com'],
  language: 'vi' as const,
};

describe('quotation email service (UC-Q09)', () => {
  beforeEach(() => vi.mocked(sendQuotationInTx).mockClear());

  it('first email on a draft marks it sent, logs it and replies to the seller', async () => {
    const { service, send, insert } = setup('DRAFT');
    const log = await service.send(sale, 5, { ...body, message: 'Gửi anh' });
    expect(sendQuotationInTx).toHaveBeenCalledTimes(1);
    expect(insert).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ markedSent: true, ccEmails: ['boss@example.com'], message: 'Gửi anh' }),
    );
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'agent@example.com',
        cc: ['boss@example.com'],
        replyTo: 'sale01@bbk.local',
        subject: '[BBK Travel] Báo giá Huế 3N2Đ · BG-1 v1',
      }),
    );
    expect(log).toMatchObject({ id: 9, sentByName: 'Trần Thu Hà', sentAt: '2026-11-24T01:02:03.000Z' });
  });

  it('resending an already sent quotation does not run the send step again', async () => {
    const { service, insert } = setup('CONFIRMED');
    await service.send(sale, 5, { ...body, subject: 'Báo giá cập nhật' });
    expect(sendQuotationInTx).not.toHaveBeenCalled();
    expect(insert).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ markedSent: false, subject: 'Báo giá cập nhật' }),
    );
  });

  it('fails (so the transaction rolls back) when SMTP is off or errors', async () => {
    await expect(setup('DRAFT', false).service.send(sale, 5, body)).rejects.toThrow(/SMTP/);
    await expect(setup('SENT', new Error('Invalid login')).service.send(sale, 5, body)).rejects.toThrow(
      /Không gửi được email: Invalid login/,
    );
  });

  it('refuses cancelled quotations', async () => {
    await expect(setup('CANCELLED').service.send(sale, 5, body)).rejects.toBeInstanceOf(BusinessRuleError);
  });

  it('preview pre-fills the partner email', async () => {
    const p = await setup('SENT').service.preview(5, 'en');
    expect(p).toMatchObject({ to: 'agent@example.com', contactName: 'Anh Lâm', smtpConfigured: true });
    expect(p.html).toContain('Dear Anh Lâm — Happy Travel,');
  });
});
