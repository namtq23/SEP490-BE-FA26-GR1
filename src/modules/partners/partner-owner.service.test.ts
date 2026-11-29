import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Executor } from '../../db/database.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
import type { PartnerOwnerRepository } from './partner-owner.repository.js';
import { createPartnerOwnerService } from './partner-owner.service.js';

const HEAD = 1;
const SALE_A = 2;
const SALE_B = 3;
const PRICER = 4;

type User = { id: number; status: string; fullName: string; isSale: boolean };
const users: Record<number, User> = {
  [SALE_A]: { id: SALE_A, status: 'ACTIVE', fullName: 'Sale A', isSale: true },
  [SALE_B]: { id: SALE_B, status: 'ACTIVE', fullName: 'Sale B', isSale: true },
  [PRICER]: { id: PRICER, status: 'ACTIVE', fullName: 'Nhân viên giá', isSale: false },
};

function setup(ownerUserId: number | null, opts: { owned?: number[]; openQuotes?: string[] } = {}) {
  const partner = { id: 10, code: 'ABC', name: 'ABC Travel', ownerUserId };
  const repo = {
    lockPartner: vi.fn(async (_db: Executor, id: number) => (id === 10 ? partner : undefined)),
    lockOwnedBy: vi.fn(async () =>
      (opts.owned ?? []).map((id) => ({ id, code: `P${id}`, name: `P${id}`, ownerUserId: SALE_A })),
    ),
    exists: vi.fn(async (_db: Executor, id: number) => id === 10),
    findUser: vi.fn(async (_db: Executor, id: number) => users[id]),
    setOwner: vi.fn(),
    logHistory: vi.fn(async (_db: Executor, rows: unknown[]) => rows.map((_, i) => 100 + i)),
    openQuotationNumbers: vi.fn(async () => opts.openQuotes ?? []),
    shareQuotations: vi.fn(),
    history: vi.fn(async () => []),
  } as unknown as PartnerOwnerRepository;
  const notify = vi.fn();
  const getPartner = vi.fn(async (id: number) => ({ id }));
  const db = {} as Executor;
  const service = createPartnerOwnerService({
    db,
    runInTx: ((_: number, fn: (trx: Executor) => unknown) => fn(db)) as never,
    repo,
    notify,
    getPartner,
  });
  return { service, repo, notify, getPartner };
}

describe('partner owner (sale phụ trách mã khách)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('first assignment: no reason needed, history from=null, notifies only the new sale', async () => {
    const { service, repo, notify } = setup(null);
    await service.assign(HEAD, 10, { userId: SALE_A, reason: null });
    expect(repo.setOwner).toHaveBeenCalledWith({}, [10], SALE_A);
    expect(repo.logHistory).toHaveBeenCalledWith({}, [
      { partnerAgentId: 10, fromUserId: null, toUserId: SALE_A, reason: null, actorId: HEAD },
    ]);
    const rows = notify.mock.calls[0]![1];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ recipientId: SALE_A, kind: 'partner_owner_assigned' });
  });

  it('transfer requires a reason', async () => {
    const { service, repo } = setup(SALE_A);
    await expect(service.assign(HEAD, 10, { userId: SALE_B, reason: null })).rejects.toThrow(
      BusinessRuleError,
    );
    expect(repo.setOwner).not.toHaveBeenCalled();
  });

  it('transfer shares open quotations with the new sale and notifies both sales', async () => {
    const { service, repo, notify } = setup(SALE_A, { openQuotes: ['BG-1', 'BG-2'] });
    await service.assign(HEAD, 10, { userId: SALE_B, reason: 'Sale A nghỉ việc' });
    expect(repo.openQuotationNumbers).toHaveBeenCalledWith({}, [10], SALE_B);
    expect(repo.shareQuotations).toHaveBeenCalledWith({}, ['BG-1', 'BG-2'], SALE_B, HEAD);
    const kinds = notify.mock.calls[0]![1].map((r: { recipientId: number; kind: string }) => [
      r.recipientId,
      r.kind,
    ]);
    expect(kinds).toEqual([
      [SALE_B, 'partner_owner_assigned'],
      [SALE_A, 'partner_owner_revoked'],
    ]);
  });

  it('rejects same owner, non-sale target, inactive target and unknown partner', async () => {
    await expect(setup(SALE_A).service.assign(HEAD, 10, { userId: SALE_A, reason: 'x' })).rejects.toThrow(
      /đang phụ trách/,
    );
    await expect(setup(null).service.assign(HEAD, 10, { userId: PRICER, reason: null })).rejects.toThrow(
      /tài khoản Sale đang hoạt động/,
    );
    users[SALE_B]!.status = 'INACTIVE';
    await expect(setup(null).service.assign(HEAD, 10, { userId: SALE_B, reason: null })).rejects.toThrow(
      BusinessRuleError,
    );
    users[SALE_B]!.status = 'ACTIVE';
    await expect(setup(null).service.assign(HEAD, 99, { userId: SALE_A, reason: null })).rejects.toThrow(
      NotFoundError,
    );
  });

  it('bulk transfer moves every partner of the old sale in one go', async () => {
    const { service, repo, notify } = setup(null, { owned: [10, 11, 12], openQuotes: ['BG-9'] });
    const res = await service.bulkTransfer(HEAD, {
      fromUserId: SALE_A,
      toUserId: SALE_B,
      reason: 'Nghỉ việc',
    });
    expect(res).toEqual({ transferredCount: 3, sharedQuotationCount: 1 });
    expect(repo.setOwner).toHaveBeenCalledWith({}, [10, 11, 12], SALE_B);
    expect(notify.mock.calls[0]![1]).toHaveLength(1);
  });

  it('bulk transfer: same sale → 422, nothing owned → no-op', async () => {
    const same = setup(null);
    await expect(
      same.service.bulkTransfer(HEAD, { fromUserId: SALE_A, toUserId: SALE_A, reason: 'x' }),
    ).rejects.toThrow(BusinessRuleError);
    const empty = setup(null, { owned: [] });
    const res = await empty.service.bulkTransfer(HEAD, { fromUserId: SALE_A, toUserId: SALE_B, reason: 'x' });
    expect(res).toEqual({ transferredCount: 0, sharedQuotationCount: 0 });
    expect(empty.repo.setOwner).not.toHaveBeenCalled();
  });

  it('history of an unknown partner → 404', async () => {
    await expect(setup(null).service.history(99)).rejects.toThrow(NotFoundError);
  });
});
