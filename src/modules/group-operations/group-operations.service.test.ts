import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import {
  BusinessRuleError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../shared/errors/index.js';

vi.mock('./group-operations.repository.js', () => ({
  operationsRepository: {
    isSeller: vi.fn(),
    queue: vi.fn(),
    staff: vi.fn(),
    groups: vi.fn(),
    group: vi.fn(),
    guests: vi.fn(),
    requests: vi.fn(),
    request: vi.fn(),
    messages: vi.fn(),
    rates: vi.fn(),
    rate: vi.fn(),
    quote: vi.fn(),
    insertGuest: vi.fn(),
    insertRate: vi.fn(),
    insertRequest: vi.fn(),
    message: vi.fn(),
    updateRequest: vi.fn(),
    guestStatus: vi.fn(),
    lockRequests: vi.fn(),
    editGuest: vi.fn(),
    removeGuest: vi.fn(),
  },
}));
vi.mock('./group-status.repository.js', () => ({
  groupStatusRepository: { sync: vi.fn(), set: vi.fn(), hasFeedback: vi.fn(), history: vi.fn() },
}));
vi.mock('./group-guests.service.js', () => ({ createGroupGuestsService: vi.fn() }));
vi.mock('./internal-visa-rates.service.js', () => ({ createInternalVisaRatesService: vi.fn() }));
vi.mock('./group-transport.service.js', () => ({ snapshotTransport: vi.fn(), transportOptions: vi.fn() }));
vi.mock('./group-operations.workflow.js', () => ({ checkTransition: vi.fn() }));
vi.mock('./evisa-profile.service.js', () => ({
  evisaMissingFields: vi.fn(() => []),
  validateEvisaDocuments: vi.fn(async () => {}),
}));

const { createOperationsService } = await import('./group-operations.service.js');
const { operationsRepository: r } = await import('./group-operations.repository.js');
const { groupStatusRepository: statusRepo } = await import('./group-status.repository.js');
const { createGroupGuestsService } = await import('./group-guests.service.js');
const { createInternalVisaRatesService } = await import('./internal-visa-rates.service.js');
const { snapshotTransport, transportOptions } = await import('./group-transport.service.js');
const { checkTransition } = await import('./group-operations.workflow.js');
const { evisaMissingFields, validateEvisaDocuments } = await import('./evisa-profile.service.js');

const SELLER = 1;
const STAFF = 2;
const GROUP = { id: 5, sellerId: SELLER, startDate: '2026-01-01', status: 'ACTIVE' };

function baseReq(overrides: Record<string, unknown> = {}) {
  return {
    id: 10,
    groupId: 5,
    kind: 'VISA',
    assignedTo: STAFF,
    status: 'ACCEPTED',
    revision: 1,
    customerConfirmed: false,
    details: { title: 't', deadline: '2026-02-01', requirements: '', rateId: null, guestIds: [] },
    ...overrides,
  };
}

let guestsServiceStub: {
  add: ReturnType<typeof vi.fn>;
  edit: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
};
let ratesServiceStub: { create: ReturnType<typeof vi.fn> };
let txHelper: ReturnType<typeof fakeTxRunner>;

function setup() {
  vi.clearAllMocks();
  (r.isSeller as ReturnType<typeof vi.fn>).mockResolvedValue(true);
  (r.staff as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: STAFF }]);
  (r.group as ReturnType<typeof vi.fn>).mockResolvedValue({ ...GROUP });
  (r.requests as ReturnType<typeof vi.fn>).mockResolvedValue([baseReq()]);
  (r.guests as ReturnType<typeof vi.fn>).mockResolvedValue([]);
  (r.messages as ReturnType<typeof vi.fn>).mockResolvedValue([]);
  (r.message as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
  (r.updateRequest as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
  (r.request as ReturnType<typeof vi.fn>).mockResolvedValue(baseReq());
  (r.insertRequest as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 99 });
  (r.guestStatus as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
  (statusRepo.sync as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
  (statusRepo.set as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
  (statusRepo.hasFeedback as ReturnType<typeof vi.fn>).mockResolvedValue(false);
  (statusRepo.history as ReturnType<typeof vi.fn>).mockResolvedValue([]);
  (checkTransition as ReturnType<typeof vi.fn>).mockReturnValue(undefined);
  (evisaMissingFields as ReturnType<typeof vi.fn>).mockReturnValue([]);
  (validateEvisaDocuments as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
  (snapshotTransport as ReturnType<typeof vi.fn>).mockResolvedValue({ foo: 'bar' });
  (transportOptions as ReturnType<typeof vi.fn>).mockResolvedValue([]);

  guestsServiceStub = {
    add: vi.fn(async () => {}),
    edit: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
  };
  (createGroupGuestsService as ReturnType<typeof vi.fn>).mockReturnValue(guestsServiceStub);
  ratesServiceStub = { create: vi.fn(async () => ({ id: 1 })) };
  (createInternalVisaRatesService as ReturnType<typeof vi.fn>).mockReturnValue(ratesServiceStub);

  txHelper = fakeTxRunner();
  const service = createOperationsService(fakeDb, txHelper.runInTx);
  return { service };
}

describe('group-operations.service', () => {
  beforeEach(() => setup());

  describe('get / role / access', () => {
    it('seller sees full guests + requests and the get() assembly', async () => {
      const { service } = setup();
      (r.requests as ReturnType<typeof vi.fn>).mockResolvedValue([
        { id: 10, kind: 'VISA', assignedTo: STAFF, status: 'ACCEPTED' },
      ]);
      (r.guests as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: 1, fullName: 'A' }]);
      const result = await service.get(SELLER, 5);
      expect(result.canSell).toBe(true);
      expect(result.requests).toHaveLength(1);
      expect(result.guests[0]).toMatchObject({ id: 1, fullName: 'A', evisaMissingFields: [] });
      expect(statusRepo.sync).toHaveBeenCalled();
    });

    it('operations staff without a VISA request sees no guests', async () => {
      const { service } = setup();
      (r.isSeller as ReturnType<typeof vi.fn>).mockResolvedValue(false);
      (r.requests as ReturnType<typeof vi.fn>).mockResolvedValue([
        { id: 11, kind: 'TRANSPORT', assignedTo: STAFF, status: 'SUBMITTED' },
      ]);
      const result = await service.get(STAFF, 5);
      expect(result.guests).toEqual([]);
    });

    it('throws NotFoundError when the group does not exist', async () => {
      const { service } = setup();
      (r.group as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
      await expect(service.get(SELLER, 5)).rejects.toBeInstanceOf(NotFoundError);
    });

    it('throws ForbiddenError for a non-seller/non-operations actor', async () => {
      const { service } = setup();
      (r.isSeller as ReturnType<typeof vi.fn>).mockResolvedValue(false);
      (r.staff as ReturnType<typeof vi.fn>).mockResolvedValue([]);
      await expect(service.get(99, 5)).rejects.toBeInstanceOf(ForbiddenError);
    });

    it('throws ForbiddenError when a different seller tries to access the group', async () => {
      const { service } = setup();
      (r.requests as ReturnType<typeof vi.fn>).mockResolvedValue([]);
      await expect(service.get(999, 5)).rejects.toBeInstanceOf(ForbiddenError);
    });

    it('queue() requires the operations audience', async () => {
      const { service } = setup();
      (r.isSeller as ReturnType<typeof vi.fn>).mockResolvedValue(true);
      (r.staff as ReturnType<typeof vi.fn>).mockResolvedValue([]);
      await expect(service.queue(SELLER)).rejects.toBeInstanceOf(ForbiddenError);
    });

    it('staff() requires the seller audience', async () => {
      const { service } = setup();
      (r.isSeller as ReturnType<typeof vi.fn>).mockResolvedValue(false);
      await expect(service.staff(STAFF)).rejects.toBeInstanceOf(ForbiddenError);
    });

    it('list() filters to the seller own groups', async () => {
      const { service } = setup();
      (r.groups as ReturnType<typeof vi.fn>).mockResolvedValue([
        { sellerId: SELLER, guestCount: '2' },
        { sellerId: 42, guestCount: null },
      ]);
      const rows = await service.list(SELLER);
      expect(rows).toEqual([{ sellerId: SELLER, guestCount: 2 }]);
    });
  });

  describe('setStatus', () => {
    it('forbids a non-seller from changing status', async () => {
      const { service } = setup();
      (r.isSeller as ReturnType<typeof vi.fn>).mockResolvedValue(false);
      (r.staff as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: STAFF }]);
      await expect(service.setStatus(STAFF, 5, { to: 'COMPLETED' } as never)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    });

    it('seller sets status and the transaction is recorded under the actor', async () => {
      const { service } = setup();
      await service.setStatus(SELLER, 5, { to: 'COMPLETED', reason: ' ok ' } as never);
      expect(statusRepo.set).toHaveBeenCalledWith(expect.anything(), 5, 'COMPLETED', 'ok', SELLER);
      expect(txHelper.actors).toEqual([SELLER]);
    });

    it('blocks starting the tour while a guest needing visa has no delivered visa', async () => {
      const { service } = setup();
      (r.guests as ReturnType<typeof vi.fn>).mockResolvedValue([
        { id: 1, fullName: 'CHEN YU-TING', needsVisa: true, visaStatus: 'RESULT_READY' },
        { id: 2, fullName: 'NGUYEN THU LAN', needsVisa: false, visaStatus: 'MISSING' },
      ]);
      await expect(service.setStatus(SELLER, 5, { to: 'RUNNING' } as never)).rejects.toBeInstanceOf(BusinessRuleError);
      expect(statusRepo.set).not.toHaveBeenCalled();
    });

    it('starts the tour once every guest needing visa has it delivered', async () => {
      const { service } = setup();
      (r.guests as ReturnType<typeof vi.fn>).mockResolvedValue([
        { id: 1, fullName: 'CHEN YU-TING', needsVisa: true, visaStatus: 'DELIVERED' },
      ]);
      await service.setStatus(SELLER, 5, { to: 'RUNNING' } as never);
      expect(statusRepo.set).toHaveBeenCalledWith(expect.anything(), 5, 'RUNNING', null, SELLER);
    });
  });

  describe('guest delegation', () => {
    it('addGuest delegates to the guests service then refreshes', async () => {
      const { service } = setup();
      const input = { fullName: 'X' } as never;
      const result = await service.addGuest(SELLER, 5, input);
      expect(guestsServiceStub.add).toHaveBeenCalledWith(SELLER, 5, input);
      expect(result.canSell).toBe(true);
    });

    it('editGuest delegates to the guests service then refreshes', async () => {
      const { service } = setup();
      const input = { fullName: 'X' } as never;
      await service.editGuest(SELLER, 5, 7, input);
      expect(guestsServiceStub.edit).toHaveBeenCalledWith(SELLER, 5, 7, input);
    });

    it('removeGuest delegates to the guests service then refreshes', async () => {
      const { service } = setup();
      await service.removeGuest(SELLER, 5, 7);
      expect(guestsServiceStub.remove).toHaveBeenCalledWith(SELLER, 5, 7);
    });
  });

  describe('rate', () => {
    it('delegates to a fresh internal-visa-rates service', async () => {
      const { service } = setup();
      const input = { name: 'R' } as never;
      await service.rate(SELLER, input);
      expect(createInternalVisaRatesService).toHaveBeenCalledWith(fakeDb, txHelper.runInTx);
      expect(ratesServiceStub.create).toHaveBeenCalledWith(SELLER, input);
    });
  });

  describe('request()', () => {
    it('forbids a non-seller from creating a request', async () => {
      const { service } = setup();
      (r.isSeller as ReturnType<typeof vi.fn>).mockResolvedValue(false);
      (r.staff as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: STAFF }]);
      await expect(
        service.request(STAFF, 5, { kind: 'VISA', assignedTo: null, details: {} } as never),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });

    it('refuses once the group is done or cancelled', async () => {
      const { service } = setup();
      (r.group as ReturnType<typeof vi.fn>).mockResolvedValue({ ...GROUP, status: 'DONE' });
      await expect(
        service.request(SELLER, 5, { kind: 'VISA', assignedTo: null, details: {} } as never),
      ).rejects.toBeInstanceOf(BusinessRuleError);
    });

    it('refuses to create a TRANSPORT request (stopped feature)', async () => {
      const { service } = setup();
      await expect(
        service.request(SELLER, 5, { kind: 'TRANSPORT', assignedTo: null, details: {} } as never),
      ).rejects.toBeInstanceOf(BusinessRuleError);
    });

    it('refuses a duplicate request kind for the group', async () => {
      const { service } = setup();
      (r.requests as ReturnType<typeof vi.fn>).mockResolvedValue([
        { id: 1, kind: 'VISA', assignedTo: null, status: 'SUBMITTED' },
      ]);
      await expect(
        service.request(SELLER, 5, { kind: 'VISA', assignedTo: null, details: { title: 't' } } as never),
      ).rejects.toBeInstanceOf(ConflictError);
    });

    it('refuses to assign to someone who is not active staff', async () => {
      const { service } = setup();
      (r.staff as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: STAFF }]);
      (r.requests as ReturnType<typeof vi.fn>).mockResolvedValue([]);
      await expect(
        service.request(SELLER, 5, {
          kind: 'VISA',
          assignedTo: 777,
          details: { title: 't' },
        } as never),
      ).rejects.toBeInstanceOf(BusinessRuleError);
    });

    it('creates an open VISA request and logs the creation message', async () => {
      const { service } = setup();
      (r.requests as ReturnType<typeof vi.fn>).mockResolvedValue([]);
      await service.request(SELLER, 5, {
        kind: 'VISA',
        assignedTo: null,
        details: { title: 'Visa cho đoàn', rateId: 5, guestIds: [1, 2] },
      } as never);
      expect(r.insertRequest).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          groupId: 5,
          kind: 'VISA',
          assignedTo: null,
          details: JSON.stringify({ title: 'Visa cho đoàn', rateId: null, guestIds: [] }),
        }),
      );
      expect(r.message).toHaveBeenCalledWith(
        expect.anything(),
        99,
        SELLER,
        'Tạo phiếu Visa cho đoàn',
        'CREATED',
      );
    });
  });

  describe('action()', () => {
    it('throws NotFoundError when the request is missing', async () => {
      const { service } = setup();
      (r.request as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
      await expect(
        service.action(SELLER, 10, { action: 'COMMENT', body: 'hi' } as never),
      ).rejects.toBeInstanceOf(NotFoundError);
    });

    it('reports a conflict when another staff member already claimed an open request', async () => {
      const { service } = setup();
      const OTHER_STAFF = 3;
      (r.staff as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: STAFF }, { id: OTHER_STAFF }]);
      (r.request as ReturnType<typeof vi.fn>).mockResolvedValue(
        baseReq({ assignedTo: STAFF, status: 'SUBMITTED' }),
      );
      await expect(
        service.action(OTHER_STAFF, 10, {
          action: 'STATUS',
          status: 'ACCEPTED',
          body: '',
          revision: 1,
        } as never),
      ).rejects.toBeInstanceOf(ConflictError);
    });

    it('forbids an outsider with no role on the request', async () => {
      const { service } = setup();
      (r.isSeller as ReturnType<typeof vi.fn>).mockResolvedValue(false);
      (r.staff as ReturnType<typeof vi.fn>).mockResolvedValue([]);
      await expect(
        service.action(999, 10, { action: 'COMMENT', body: 'hi' } as never),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });

    it('forbids acting on a draft request unless you are the seller', async () => {
      const { service } = setup();
      (r.request as ReturnType<typeof vi.fn>).mockResolvedValue(baseReq({ status: 'DRAFT' }));
      await expect(
        service.action(STAFF, 10, { action: 'COMMENT', body: 'hi' } as never),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });

    it('legacy TRANSPORT requests are read-only', async () => {
      const { service } = setup();
      (r.request as ReturnType<typeof vi.fn>).mockResolvedValue(baseReq({ kind: 'TRANSPORT' }));
      await expect(
        service.action(SELLER, 10, { action: 'COMMENT', body: 'hi' } as never),
      ).rejects.toBeInstanceOf(BusinessRuleError);
    });

    it('COMMENT works even on a closed group and does not require a revision match', async () => {
      const { service } = setup();
      (r.group as ReturnType<typeof vi.fn>).mockResolvedValue({ ...GROUP, status: 'DONE' });
      await service.action(SELLER, 10, { action: 'COMMENT', body: 'hi' } as never);
      expect(r.message).toHaveBeenCalledWith(expect.anything(), 10, SELLER, 'hi');
    });

    it('refuses other actions once the group is done/cancelled', async () => {
      const { service } = setup();
      (r.group as ReturnType<typeof vi.fn>).mockResolvedValue({ ...GROUP, status: 'DONE' });
      await expect(
        service.action(SELLER, 10, { action: 'CONFIRM', body: '', revision: 1 } as never),
      ).rejects.toBeInstanceOf(BusinessRuleError);
    });

    it('rejects a stale revision', async () => {
      const { service } = setup();
      await expect(
        service.action(SELLER, 10, { action: 'CONFIRM', body: '', revision: 999 } as never),
      ).rejects.toBeInstanceOf(ConflictError);
    });

    it('refuses to act on a closed request', async () => {
      const { service } = setup();
      (r.request as ReturnType<typeof vi.fn>).mockResolvedValue(baseReq({ status: 'COMPLETED' }));
      await expect(
        service.action(SELLER, 10, { action: 'CONFIRM', body: '', revision: 1 } as never),
      ).rejects.toBeInstanceOf(BusinessRuleError);
    });

    describe('PREPARE', () => {
      it('forbids a non-staff actor', async () => {
        const { service } = setup();
        await expect(
          service.action(SELLER, 10, {
            action: 'PREPARE',
            rateId: null,
            guestIds: [],
            body: '',
            revision: 1,
          } as never),
        ).rejects.toBeInstanceOf(ForbiddenError);
      });

      it('requires the request to have been accepted first', async () => {
        const { service } = setup();
        (r.request as ReturnType<typeof vi.fn>).mockResolvedValue(baseReq({ status: 'SUBMITTED' }));
        await expect(
          service.action(STAFF, 10, {
            action: 'PREPARE',
            rateId: null,
            guestIds: [],
            body: '',
            revision: 1,
          } as never),
        ).rejects.toBeInstanceOf(BusinessRuleError);
      });

      it('refuses to drop a guest already in processing', async () => {
        const { service } = setup();
        (r.request as ReturnType<typeof vi.fn>).mockResolvedValue(
          baseReq({ details: { title: 't', rateId: 5, guestIds: [1] } }),
        );
        (r.guests as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: 1, visaStatus: 'PROCESSING' }]);
        await expect(
          service.action(STAFF, 10, {
            action: 'PREPARE',
            rateId: 5,
            guestIds: [],
            body: '',
            revision: 1,
          } as never),
        ).rejects.toBeInstanceOf(BusinessRuleError);
      });

      it('clears the rate/guest list when no guests are selected', async () => {
        const { service } = setup();
        await service.action(STAFF, 10, {
          action: 'PREPARE',
          rateId: null,
          guestIds: [],
          body: 'ok',
          revision: 1,
        } as never);
        expect(r.updateRequest).toHaveBeenCalledWith(
          expect.anything(),
          10,
          expect.objectContaining({ customerConfirmed: false }),
        );
      });

      it('snapshots the rate when guests are selected', async () => {
        const { service } = setup();
        (r.guests as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: 1, needsVisa: true }]);
        (r.rate as ReturnType<typeof vi.fn>).mockResolvedValue({
          status: 'APPROVED',
          validFrom: '2025-01-01',
          validUntil: null,
          unitPrice: 10,
          currencyCode: 'USD',
          name: 'R1',
        });
        await service.action(STAFF, 10, {
          action: 'PREPARE',
          rateId: 5,
          guestIds: [1],
          body: 'ok',
          revision: 1,
        } as never);
        const payload = JSON.parse((r.updateRequest as ReturnType<typeof vi.fn>).mock.calls[0]![2].details);
        expect(payload).toMatchObject({ rateId: 5, guestIds: [1], unitPrice: 10, totalAmount: 10 });
      });
    });

    describe('CONFIRM', () => {
      it('forbids a non-seller', async () => {
        const { service } = setup();
        await expect(
          service.action(STAFF, 10, { action: 'CONFIRM', body: '', revision: 1 } as never),
        ).rejects.toBeInstanceOf(ForbiddenError);
      });

      it('requires the visa list and rate to be chosen first', async () => {
        const { service } = setup();
        await expect(
          service.action(SELLER, 10, { action: 'CONFIRM', body: '', revision: 1 } as never),
        ).rejects.toBeInstanceOf(BusinessRuleError);
      });

      it('confirms once the rate and guests are set', async () => {
        const { service } = setup();
        (r.request as ReturnType<typeof vi.fn>).mockResolvedValue(
          baseReq({ details: { title: 't', rateId: 5, guestIds: [1] } }),
        );
        await service.action(SELLER, 10, { action: 'CONFIRM', body: '', revision: 1 } as never);
        expect(r.updateRequest).toHaveBeenCalledWith(expect.anything(), 10, { customerConfirmed: true });
      });
    });

    describe('AMEND', () => {
      it('refuses once the request has been submitted and not yet accepted', async () => {
        const { service } = setup();
        (r.request as ReturnType<typeof vi.fn>).mockResolvedValue(baseReq({ status: 'SUBMITTED' }));
        await expect(
          service.action(SELLER, 10, {
            action: 'AMEND',
            details: { title: 'x' },
            body: '',
            revision: 1,
          } as never),
        ).rejects.toBeInstanceOf(BusinessRuleError);
      });

      it('amends a VISA request detail and resets to NEEDS_INFO', async () => {
        const { service } = setup();
        await service.action(SELLER, 10, {
          action: 'AMEND',
          details: { title: 'new', deadline: '2026-03-01', requirements: 'r' },
          body: '',
          revision: 1,
        } as never);
        expect(r.updateRequest).toHaveBeenCalledWith(
          expect.anything(),
          10,
          expect.objectContaining({ customerConfirmed: false, status: 'NEEDS_INFO' }),
        );
      });
    });

    describe('STATUS', () => {
      it('delegates the transition check to checkTransition', async () => {
        const { service } = setup();
        await service.action(SELLER, 10, {
          action: 'STATUS',
          status: 'NEEDS_INFO',
          body: '',
          revision: 1,
        } as never);
        expect(checkTransition).toHaveBeenCalledWith('ACCEPTED', 'NEEDS_INFO', true, false, false);
      });

      it('surfaces the BusinessRuleError thrown by checkTransition', async () => {
        const { service } = setup();
        (checkTransition as ReturnType<typeof vi.fn>).mockImplementation(() => {
          throw new BusinessRuleError('bad transition');
        });
        await expect(
          service.action(SELLER, 10, {
            action: 'STATUS',
            status: 'NEEDS_INFO',
            body: '',
            revision: 1,
          } as never),
        ).rejects.toBeInstanceOf(BusinessRuleError);
      });

      it('refuses to move to PROCESSING without a prepared rate/guest list', async () => {
        const { service } = setup();
        await expect(
          service.action(SELLER, 10, {
            action: 'STATUS',
            status: 'PROCESSING',
            body: '',
            revision: 1,
          } as never),
        ).rejects.toBeInstanceOf(BusinessRuleError);
      });

      it('refuses to move to PROCESSING while a selected guest still lacks a visa document', async () => {
        const { service } = setup();
        (r.request as ReturnType<typeof vi.fn>).mockResolvedValue(
          baseReq({ details: { title: 't', rateId: 5, guestIds: [1] } }),
        );
        (r.guests as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: 1, visaStatus: 'MISSING' }]);
        await expect(
          service.action(SELLER, 10, {
            action: 'STATUS',
            status: 'PROCESSING',
            body: '',
            revision: 1,
          } as never),
        ).rejects.toBeInstanceOf(BusinessRuleError);
      });

      it('allows PROCESSING once every selected guest is at least READY', async () => {
        const { service } = setup();
        (r.request as ReturnType<typeof vi.fn>).mockResolvedValue(
          baseReq({ details: { title: 't', rateId: 5, guestIds: [1] } }),
        );
        (r.guests as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: 1, visaStatus: 'READY' }]);
        await service.action(SELLER, 10, {
          action: 'STATUS',
          status: 'PROCESSING',
          body: '',
          revision: 1,
        } as never);
        expect(r.updateRequest).toHaveBeenCalledWith(
          expect.anything(),
          10,
          expect.objectContaining({ status: 'PROCESSING' }),
        );
      });

      it('moves every READY guest to PROCESSING together with the request (one submission)', async () => {
        const { service } = setup();
        (r.request as ReturnType<typeof vi.fn>).mockResolvedValue(
          baseReq({ details: { title: 't', rateId: 5, guestIds: [1, 2, 3] } }),
        );
        (r.guests as ReturnType<typeof vi.fn>).mockResolvedValue([
          { id: 1, visaStatus: 'READY' },
          { id: 2, visaStatus: 'PROCESSING' },
          { id: 3, visaStatus: 'READY' },
          { id: 4, visaStatus: 'READY' },
        ]);
        await service.action(SELLER, 10, {
          action: 'STATUS',
          status: 'PROCESSING',
          body: '',
          revision: 1,
        } as never);
        const moved = (r.guestStatus as ReturnType<typeof vi.fn>).mock.calls.map((c) => [c[1], c[2]]);
        expect(moved).toEqual([
          [1, 'PROCESSING'],
          [3, 'PROCESSING'],
        ]);
      });

      it('claiming an open request also assigns it to the actor', async () => {
        const { service } = setup();
        (r.request as ReturnType<typeof vi.fn>).mockResolvedValue(
          baseReq({ assignedTo: null, status: 'SUBMITTED' }),
        );
        await service.action(STAFF, 10, {
          action: 'STATUS',
          status: 'ACCEPTED',
          body: '',
          revision: 1,
        } as never);
        expect(r.updateRequest).toHaveBeenCalledWith(
          expect.anything(),
          10,
          expect.objectContaining({ status: 'ACCEPTED', assignedTo: STAFF }),
        );
      });
    });

    describe('DOCUMENT', () => {
      it('requires the guest to be selected on this visa request', async () => {
        const { service } = setup();
        (r.guests as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: 1, fullName: 'G' }]);
        await expect(
          service.action(SELLER, 10, { action: 'DOCUMENT', guestId: 1, body: 'note', revision: 1 } as never),
        ).rejects.toBeInstanceOf(BusinessRuleError);
      });

      it('forbids a non-seller from leaving a document note', async () => {
        const { service } = setup();
        (r.request as ReturnType<typeof vi.fn>).mockResolvedValue(
          baseReq({ details: { title: 't', guestIds: [1] } }),
        );
        (r.guests as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: 1, fullName: 'G' }]);
        await expect(
          service.action(STAFF, 10, { action: 'DOCUMENT', guestId: 1, body: 'note', revision: 1 } as never),
        ).rejects.toBeInstanceOf(ForbiddenError);
      });

      it('seller records a document note for the guest', async () => {
        const { service } = setup();
        (r.request as ReturnType<typeof vi.fn>).mockResolvedValue(
          baseReq({ details: { title: 't', guestIds: [1] } }),
        );
        (r.guests as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: 1, fullName: 'Nguyễn' }]);
        await service.action(SELLER, 10, {
          action: 'DOCUMENT',
          guestId: 1,
          body: 'note',
          revision: 1,
        } as never);
        expect(r.message).toHaveBeenCalledWith(
          expect.anything(),
          10,
          SELLER,
          'Nguyễn: note',
          'DOCUMENT_NOTE',
        );
      });
    });

    describe('GUEST status transitions', () => {
      function req(guestIds: number[] = [1], status = 'PROCESSING') {
        return baseReq({ details: { title: 't', guestIds }, status });
      }

      it('forbids staff from delivering the final result (seller only)', async () => {
        const { service } = setup();
        (r.request as ReturnType<typeof vi.fn>).mockResolvedValue(req());
        (r.guests as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: 1, visaStatus: 'RESULT_READY' }]);
        await expect(
          service.action(STAFF, 10, {
            action: 'GUEST',
            guestId: 1,
            status: 'DELIVERED',
            body: '',
            revision: 1,
          } as never),
        ).rejects.toBeInstanceOf(ForbiddenError);
      });

      it('forbids a seller from doing staff-only processing steps', async () => {
        const { service } = setup();
        (r.request as ReturnType<typeof vi.fn>).mockResolvedValue(req());
        (r.guests as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: 1, visaStatus: 'READY' }]);
        await expect(
          service.action(SELLER, 10, {
            action: 'GUEST',
            guestId: 1,
            status: 'PROCESSING',
            body: '',
            revision: 1,
          } as never),
        ).rejects.toBeInstanceOf(ForbiddenError);
      });

      it('rejects a skipped status step', async () => {
        const { service } = setup();
        (r.request as ReturnType<typeof vi.fn>).mockResolvedValue(req());
        (r.guests as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: 1, visaStatus: 'MISSING' }]);
        await expect(
          service.action(STAFF, 10, {
            action: 'GUEST',
            guestId: 1,
            status: 'PROCESSING',
            body: '',
            revision: 1,
          } as never),
        ).rejects.toBeInstanceOf(BusinessRuleError);
      });

      it('READY requires a complete e-visa profile', async () => {
        const { service } = setup();
        (r.request as ReturnType<typeof vi.fn>).mockResolvedValue(
          baseReq({ details: { title: 't', guestIds: [1] }, status: 'ACCEPTED' }),
        );
        (r.guests as ReturnType<typeof vi.fn>).mockResolvedValue([
          { id: 1, visaStatus: 'MISSING', fullName: 'G', nationality: 'VN', profile: {} },
        ]);
        (evisaMissingFields as ReturnType<typeof vi.fn>).mockReturnValue(['passportNumber']);
        await expect(
          service.action(STAFF, 10, {
            action: 'GUEST',
            guestId: 1,
            status: 'READY',
            body: '',
            revision: 1,
          } as never),
        ).rejects.toBeInstanceOf(BusinessRuleError);
      });

      it('moves a guest to READY once the e-visa profile is complete', async () => {
        const { service } = setup();
        (r.request as ReturnType<typeof vi.fn>).mockResolvedValue(
          baseReq({ details: { title: 't', guestIds: [1] }, status: 'ACCEPTED' }),
        );
        (r.guests as ReturnType<typeof vi.fn>).mockResolvedValue([
          { id: 1, visaStatus: 'MISSING', fullName: 'G', nationality: 'VN', profile: {} },
        ]);
        await service.action(STAFF, 10, {
          action: 'GUEST',
          guestId: 1,
          status: 'READY',
          body: '',
          revision: 1,
        } as never);
        expect(r.guestStatus).toHaveBeenCalledWith(expect.anything(), 1, 'READY');
      });

      it('requires the request itself to be PROCESSING before processing/result steps', async () => {
        const { service } = setup();
        (r.request as ReturnType<typeof vi.fn>).mockResolvedValue(
          baseReq({ details: { title: 't', guestIds: [1] }, status: 'ACCEPTED' }),
        );
        (r.guests as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: 1, visaStatus: 'READY' }]);
        await expect(
          service.action(STAFF, 10, {
            action: 'GUEST',
            guestId: 1,
            status: 'PROCESSING',
            body: '',
            revision: 1,
          } as never),
        ).rejects.toBeInstanceOf(BusinessRuleError);
      });

      it('seller delivers the final result once ready', async () => {
        const { service } = setup();
        (r.request as ReturnType<typeof vi.fn>).mockResolvedValue(req([1], 'PROCESSING'));
        (r.guests as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: 1, visaStatus: 'RESULT_READY' }]);
        await service.action(SELLER, 10, {
          action: 'GUEST',
          guestId: 1,
          status: 'DELIVERED',
          body: '',
          revision: 1,
        } as never);
        expect(r.guestStatus).toHaveBeenCalledWith(expect.anything(), 1, 'DELIVERED');
        expect(r.updateRequest).toHaveBeenCalledWith(expect.anything(), 10, {});
      });
    });
  });
});
