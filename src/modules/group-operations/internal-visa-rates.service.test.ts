import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError } from '../../shared/errors/index.js';

vi.mock('./group-operations.repository.js', () => ({
  operationsRepository: { staff: vi.fn() },
}));
vi.mock('./internal-visa-rates.repository.js', () => ({
  internalVisaRatesRepository: {
    manager: vi.fn(),
    list: vi.fn(),
    find: vi.fn(),
    lock: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    event: vi.fn(),
    events: vi.fn(),
  },
}));

const { createInternalVisaRatesService } = await import('./internal-visa-rates.service.js');
const { operationsRepository } = await import('./group-operations.repository.js');
const { internalVisaRatesRepository: r } = await import('./internal-visa-rates.repository.js');

const CREATOR = 1;
const MANAGER = 2;

function rate(overrides: Record<string, unknown> = {}) {
  return {
    id: 7,
    name: 'Rate',
    createdBy: CREATOR,
    status: 'DRAFT',
    revision: 1,
    unitPrice: 10,
    currencyCode: 'USD',
    validFrom: '2026-01-01',
    validUntil: null,
    ...overrides,
  };
}

function setup() {
  vi.clearAllMocks();
  (operationsRepository.staff as ReturnType<typeof vi.fn>).mockResolvedValue([
    { id: CREATOR },
    { id: MANAGER },
  ]);
  (r.manager as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
  (r.list as ReturnType<typeof vi.fn>).mockResolvedValue([]);
  (r.find as ReturnType<typeof vi.fn>).mockResolvedValue(rate());
  (r.lock as ReturnType<typeof vi.fn>).mockResolvedValue(rate());
  (r.create as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 7 });
  (r.update as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
  (r.event as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
  (r.events as ReturnType<typeof vi.fn>).mockResolvedValue([]);

  const tx = fakeTxRunner();
  const service = createInternalVisaRatesService(fakeDb, tx.runInTx);
  return { service, tx };
}

describe('internal-visa-rates.service', () => {
  beforeEach(() => setup());

  describe('scope / auth', () => {
    it('forbids a non-staff actor from listing rates', async () => {
      const { service } = setup();
      (operationsRepository.staff as ReturnType<typeof vi.fn>).mockResolvedValue([]);
      await expect(service.list(999)).rejects.toBeInstanceOf(ForbiddenError);
    });

    it('passes the manager scope through to the repository', async () => {
      const { service } = setup();
      (r.manager as ReturnType<typeof vi.fn>).mockResolvedValue({ userId: MANAGER });
      await service.list(MANAGER);
      expect(r.list).toHaveBeenCalledWith(fakeDb, MANAGER, true);
    });
  });

  describe('get', () => {
    it('404s when the rate does not exist', async () => {
      const { service } = setup();
      (r.find as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
      await expect(service.get(CREATOR, 7)).rejects.toBeInstanceOf(NotFoundError);
    });

    it('forbids a non-manager, non-creator from viewing a non-approved rate', async () => {
      const { service } = setup();
      (r.find as ReturnType<typeof vi.fn>).mockResolvedValue(rate({ status: 'PENDING' }));
      await expect(service.get(999, 7)).rejects.toBeInstanceOf(ForbiddenError);
    });

    it('allows any staff member (not just the creator or manager) to view an approved rate', async () => {
      const { service } = setup();
      const OTHER_STAFF = 3;
      (operationsRepository.staff as ReturnType<typeof vi.fn>).mockResolvedValue([
        { id: CREATOR },
        { id: MANAGER },
        { id: OTHER_STAFF },
      ]);
      (r.find as ReturnType<typeof vi.fn>).mockResolvedValue(rate({ status: 'APPROVED' }));
      const result = await service.get(OTHER_STAFF, 7);
      expect(result.events).toEqual([]);
    });

    it('allows the creator to view their own draft rate', async () => {
      const { service } = setup();
      const result = await service.get(CREATOR, 7);
      expect(result.id).toBe(7);
    });
  });

  describe('create', () => {
    it('creates a draft rate and logs a CREATED event', async () => {
      const { service } = setup();
      const input = { name: 'R', unitPrice: 5 };
      await service.create(CREATOR, input as never);
      expect(r.create).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ name: 'R', createdBy: CREATOR, status: 'DRAFT' }),
      );
      expect(r.event).toHaveBeenCalledWith(expect.anything(), 7, CREATOR, 'CREATED', 'Tạo giá visa nháp');
    });
  });

  describe('edit', () => {
    it('404s when the rate does not exist', async () => {
      const { service } = setup();
      (r.lock as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
      await expect(service.edit(CREATOR, 7, { revision: 1 } as never)).rejects.toBeInstanceOf(
        NotFoundError,
      );
    });

    it('forbids editing a rate created by someone else', async () => {
      const { service } = setup();
      (r.lock as ReturnType<typeof vi.fn>).mockResolvedValue(rate({ createdBy: 999 }));
      await expect(service.edit(CREATOR, 7, { revision: 1 } as never)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    });

    it('rejects a stale revision', async () => {
      const { service } = setup();
      await expect(service.edit(CREATOR, 7, { revision: 999 } as never)).rejects.toBeInstanceOf(
        ConflictError,
      );
    });

    it('refuses to edit a rate that is pending or already approved', async () => {
      const { service } = setup();
      (r.lock as ReturnType<typeof vi.fn>).mockResolvedValue(rate({ status: 'PENDING' }));
      await expect(service.edit(CREATOR, 7, { revision: 1 } as never)).rejects.toBeInstanceOf(
        BusinessRuleError,
      );
    });

    it('updates a draft rate and logs an UPDATED event', async () => {
      const { service } = setup();
      await service.edit(CREATOR, 7, {
        revision: 1,
        input: {
          name: 'New',
          unitPrice: 20,
          currencyCode: 'USD',
          validFrom: '2026-02-01',
          validUntil: null,
        },
      } as never);
      expect(r.update).toHaveBeenCalledWith(expect.anything(), 7, expect.objectContaining({ name: 'New' }));
      expect(r.event).toHaveBeenCalledWith(
        expect.anything(),
        7,
        CREATOR,
        'UPDATED',
        expect.stringContaining('New'),
      );
    });
  });

  describe('action: SUBMIT', () => {
    it('forbids submitting someone else’s rate', async () => {
      const { service } = setup();
      (r.lock as ReturnType<typeof vi.fn>).mockResolvedValue(rate({ createdBy: 999 }));
      await expect(
        service.action(CREATOR, 7, { action: 'SUBMIT', revision: 1 } as never, false),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });

    it('refuses to submit a rate that is already pending/approved', async () => {
      const { service } = setup();
      (r.lock as ReturnType<typeof vi.fn>).mockResolvedValue(rate({ status: 'PENDING' }));
      await expect(
        service.action(CREATOR, 7, { action: 'SUBMIT', revision: 1 } as never, false),
      ).rejects.toBeInstanceOf(BusinessRuleError);
    });

    it('moves a draft rate to PENDING and logs SUBMITTED', async () => {
      const { service } = setup();
      await service.action(CREATOR, 7, { action: 'SUBMIT', revision: 1, note: 'please review' } as never, false);
      expect(r.update).toHaveBeenCalledWith(
        expect.anything(),
        7,
        expect.objectContaining({ status: 'PENDING' }),
      );
      expect(r.event).toHaveBeenCalledWith(
        expect.anything(),
        7,
        CREATOR,
        'SUBMITTED',
        'please review',
      );
    });
  });

  describe('action: APPROVE / RETURN', () => {
    it('forbids a non-manager from approving', async () => {
      const { service } = setup();
      (r.lock as ReturnType<typeof vi.fn>).mockResolvedValue(rate({ status: 'PENDING' }));
      await expect(
        service.action(MANAGER, 7, { action: 'APPROVE', revision: 1 } as never, false),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });

    it('forbids a manager without approval permission', async () => {
      const { service } = setup();
      (r.manager as ReturnType<typeof vi.fn>).mockResolvedValue({ userId: MANAGER });
      (r.lock as ReturnType<typeof vi.fn>).mockResolvedValue(rate({ status: 'PENDING' }));
      await expect(
        service.action(MANAGER, 7, { action: 'APPROVE', revision: 1 } as never, false),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });

    it('forbids approving your own rate even as a manager', async () => {
      const { service } = setup();
      (r.manager as ReturnType<typeof vi.fn>).mockResolvedValue({ userId: CREATOR });
      (r.lock as ReturnType<typeof vi.fn>).mockResolvedValue(rate({ status: 'PENDING', createdBy: CREATOR }));
      await expect(
        service.action(CREATOR, 7, { action: 'APPROVE', revision: 1 } as never, true),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });

    it('refuses to approve a rate that is not pending', async () => {
      const { service } = setup();
      (r.manager as ReturnType<typeof vi.fn>).mockResolvedValue({ userId: MANAGER });
      (r.lock as ReturnType<typeof vi.fn>).mockResolvedValue(rate({ status: 'DRAFT' }));
      await expect(
        service.action(MANAGER, 7, { action: 'APPROVE', revision: 1 } as never, true),
      ).rejects.toBeInstanceOf(BusinessRuleError);
    });

    it('approves a pending rate', async () => {
      const { service } = setup();
      (r.manager as ReturnType<typeof vi.fn>).mockResolvedValue({ userId: MANAGER });
      (r.lock as ReturnType<typeof vi.fn>).mockResolvedValue(rate({ status: 'PENDING' }));
      await service.action(MANAGER, 7, { action: 'APPROVE', revision: 1, note: 'ok' } as never, true);
      expect(r.update).toHaveBeenCalledWith(
        expect.anything(),
        7,
        expect.objectContaining({ status: 'APPROVED', approvedBy: MANAGER }),
      );
      expect(r.event).toHaveBeenCalledWith(expect.anything(), 7, MANAGER, 'APPROVED', 'ok');
    });

    it('returns a pending rate', async () => {
      const { service } = setup();
      (r.manager as ReturnType<typeof vi.fn>).mockResolvedValue({ userId: MANAGER });
      (r.lock as ReturnType<typeof vi.fn>).mockResolvedValue(rate({ status: 'PENDING' }));
      await service.action(MANAGER, 7, { action: 'RETURN', revision: 1, note: 'fix price' } as never, true);
      expect(r.update).toHaveBeenCalledWith(
        expect.anything(),
        7,
        expect.objectContaining({ status: 'RETURNED' }),
      );
      expect(r.event).toHaveBeenCalledWith(expect.anything(), 7, MANAGER, 'RETURNED', 'fix price');
    });
  });
});
