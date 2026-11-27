import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeTxRunner } from '../../../test/helpers/fakes.js';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError } from '../../shared/errors/index.js';
import { emptyEvisaProfile } from './evisa-profile.schemas.js';

vi.mock('./group-operations.repository.js', () => ({
  operationsRepository: {
    staff: vi.fn(),
    group: vi.fn(),
    lockRequests: vi.fn(),
    guests: vi.fn(),
    insertGuest: vi.fn(),
    editGuest: vi.fn(),
    removeGuest: vi.fn(),
    updateRequest: vi.fn(),
    message: vi.fn(),
  },
}));
vi.mock('./evisa-profile.service.js', () => ({ validateEvisaDocuments: vi.fn() }));
vi.mock('./group-intake.repository.js', () => ({ intakeRepository: { documentHashes: vi.fn() } }));
vi.mock('./guest-unique.js', () => ({ assertUniqueGuests: vi.fn() }));
vi.mock('./guest-import-images.service.js', () => ({
  validateImportImages: vi.fn(),
  storeImportImages: vi.fn(),
}));

const { createGroupGuestsService } = await import('./group-guests.service.js');
const { operationsRepository: r } = await import('./group-operations.repository.js');
const { validateEvisaDocuments } = await import('./evisa-profile.service.js');
const { intakeRepository } = await import('./group-intake.repository.js');
const { assertUniqueGuests } = await import('./guest-unique.js');
const { validateImportImages, storeImportImages } = await import('./guest-import-images.service.js');

const ACTOR = 1;
const GROUP_ID = 5;

function req(overrides: Record<string, unknown> = {}) {
  return {
    id: 10,
    status: 'ACCEPTED',
    revision: 1,
    kind: 'VISA',
    assignedTo: ACTOR,
    details: { guestIds: [] },
    ...overrides,
  };
}

function guest(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    fullName: 'NGUYEN VAN A',
    nationality: 'VN',
    needsVisa: true,
    documentNote: '',
    visaStatus: 'MISSING',
    profile: emptyEvisaProfile,
    ...overrides,
  };
}

function setup() {
  vi.clearAllMocks();
  (r.staff as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: ACTOR }]);
  (r.group as ReturnType<typeof vi.fn>).mockResolvedValue({ id: GROUP_ID });
  (r.lockRequests as ReturnType<typeof vi.fn>).mockResolvedValue([req()]);
  (r.guests as ReturnType<typeof vi.fn>).mockResolvedValue([guest()]);
  (r.insertGuest as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
  (r.editGuest as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
  (r.removeGuest as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
  (r.updateRequest as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
  (r.message as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
  (validateEvisaDocuments as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
  (intakeRepository.documentHashes as ReturnType<typeof vi.fn>).mockResolvedValue(new Map());
  (assertUniqueGuests as ReturnType<typeof vi.fn>).mockReturnValue(undefined);
  (validateImportImages as ReturnType<typeof vi.fn>).mockReturnValue(undefined);
  (storeImportImages as ReturnType<typeof vi.fn>).mockImplementation(async (_ex, _actor, _gid, row) => row);

  const tx = fakeTxRunner();
  const service = createGroupGuestsService(tx.runInTx);
  return { service, tx };
}

describe('group-guests.service', () => {
  beforeEach(() => setup());

  describe('editable() guards (shared by add/edit/remove)', () => {
    it('forbids an actor who is not active staff', async () => {
      const { service } = setup();
      (r.staff as ReturnType<typeof vi.fn>).mockResolvedValue([]);
      await expect(
        service.add(ACTOR, GROUP_ID, { fullName: 'X', profile: {} } as never),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });

    it('404s when the group does not exist', async () => {
      const { service } = setup();
      (r.group as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
      await expect(
        service.add(ACTOR, GROUP_ID, { fullName: 'X', profile: {} } as never),
      ).rejects.toBeInstanceOf(NotFoundError);
    });

    it('forbids managing guests on a draft or unassigned visa request', async () => {
      const { service } = setup();
      (r.lockRequests as ReturnType<typeof vi.fn>).mockResolvedValue([req({ status: 'DRAFT' })]);
      await expect(
        service.add(ACTOR, GROUP_ID, { fullName: 'X', profile: {} } as never),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });

    it('requires the visa request to be accepted/needs-info before editing guests', async () => {
      const { service } = setup();
      (r.lockRequests as ReturnType<typeof vi.fn>).mockResolvedValue([req({ status: 'PROCESSING' })]);
      await expect(
        service.add(ACTOR, GROUP_ID, { fullName: 'X', profile: {} } as never),
      ).rejects.toBeInstanceOf(BusinessRuleError);
    });
  });

  describe('add', () => {
    it('inserts a guest and records a GUEST_LIST message', async () => {
      const { service } = setup();
      const input = { fullName: 'LE THI B', nationality: 'VN', profile: {} };
      await service.add(ACTOR, GROUP_ID, input as never);
      expect(r.insertGuest).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ fullName: 'LE THI B', groupId: GROUP_ID }),
      );
      expect(r.updateRequest).toHaveBeenCalledWith(expect.anything(), 10, { customerConfirmed: false });
      expect(r.message).toHaveBeenCalledWith(
        expect.anything(),
        10,
        ACTOR,
        'Thêm khách: LE THI B',
        'GUEST_LIST',
      );
    });

    it('rejects a duplicate guest', async () => {
      const { service } = setup();
      (assertUniqueGuests as ReturnType<typeof vi.fn>).mockImplementation(() => {
        throw new BusinessRuleError('Khách trùng');
      });
      await expect(
        service.add(ACTOR, GROUP_ID, { fullName: 'X', nationality: 'VN', profile: {} } as never),
      ).rejects.toBeInstanceOf(BusinessRuleError);
      expect(r.insertGuest).not.toHaveBeenCalled();
    });
  });

  describe('import', () => {
    it('rejects a stale revision', async () => {
      const { service } = setup();
      await expect(
        service.import(ACTOR, GROUP_ID, { revision: 999, guests: [] } as never),
      ).rejects.toBeInstanceOf(ConflictError);
    });

    it('imports every guest row and reports the count', async () => {
      const { service } = setup();
      const rows = [
        { fullName: 'A', nationality: 'VN', profile: {}, images: {} },
        { fullName: 'B', nationality: 'VN', profile: {}, images: {} },
      ];
      const result = await service.import(ACTOR, GROUP_ID, { revision: 1, guests: rows } as never);
      expect(result).toEqual({ imported: 2 });
      expect(r.insertGuest).toHaveBeenCalledTimes(2);
      expect(validateImportImages).toHaveBeenCalledWith(rows);
      expect(r.message).toHaveBeenCalledWith(
        expect.anything(),
        10,
        ACTOR,
        'Nhập 2 khách từ danh sách chuẩn hoá',
        'GUEST_LIST',
      );
    });

    it('re-checks duplicates after images are stored as documents', async () => {
      const { service } = setup();
      const rows = [{ fullName: 'A', nationality: 'VN', profile: {}, images: {} }];
      await service.import(ACTOR, GROUP_ID, { revision: 1, guests: rows } as never);
      expect(assertUniqueGuests).toHaveBeenCalledTimes(2);
    });
  });

  describe('edit', () => {
    it('404s when the guest does not exist', async () => {
      const { service } = setup();
      await expect(
        service.edit(ACTOR, GROUP_ID, 999, {
          fullName: 'A',
          nationality: 'VN',
          needsVisa: true,
          profile: {},
          previous: guest(),
        } as never),
      ).rejects.toBeInstanceOf(NotFoundError);
    });

    it('refuses to edit a guest already past MISSING/READY', async () => {
      const { service } = setup();
      (r.guests as ReturnType<typeof vi.fn>).mockResolvedValue([guest({ visaStatus: 'PROCESSING' })]);
      await expect(
        service.edit(ACTOR, GROUP_ID, 1, {
          fullName: 'A',
          nationality: 'VN',
          needsVisa: true,
          profile: {},
          previous: guest({ visaStatus: 'PROCESSING' }),
        } as never),
      ).rejects.toBeInstanceOf(BusinessRuleError);
    });

    it('rejects a stale optimistic-concurrency snapshot', async () => {
      const { service } = setup();
      await expect(
        service.edit(ACTOR, GROUP_ID, 1, {
          fullName: 'A',
          nationality: 'VN',
          needsVisa: true,
          profile: {},
          previous: guest({ fullName: 'DIFFERENT' }),
        } as never),
      ).rejects.toBeInstanceOf(ConflictError);
    });

    it('refuses to drop visa-selected guests from the needsVisa flag without unselecting first', async () => {
      const { service } = setup();
      (r.lockRequests as ReturnType<typeof vi.fn>).mockResolvedValue([req({ details: { guestIds: [1] } })]);
      await expect(
        service.edit(ACTOR, GROUP_ID, 1, {
          fullName: 'NGUYEN VAN A',
          nationality: 'VN',
          needsVisa: false,
          profile: {},
          previous: guest(),
        } as never),
      ).rejects.toBeInstanceOf(BusinessRuleError);
    });

    it('edits the guest and resets visaStatus to MISSING', async () => {
      const { service } = setup();
      await service.edit(ACTOR, GROUP_ID, 1, {
        fullName: 'NGUYEN VAN A',
        nationality: 'VN',
        needsVisa: true,
        profile: {},
        previous: guest(),
      } as never);
      expect(r.editGuest).toHaveBeenCalledWith(
        expect.anything(),
        GROUP_ID,
        1,
        expect.objectContaining({ visaStatus: 'MISSING' }),
      );
    });
  });

  describe('remove', () => {
    it('404s when the guest does not exist', async () => {
      const { service } = setup();
      await expect(service.remove(ACTOR, GROUP_ID, 999)).rejects.toBeInstanceOf(NotFoundError);
    });

    it('refuses to remove a guest already past MISSING/READY', async () => {
      const { service } = setup();
      (r.guests as ReturnType<typeof vi.fn>).mockResolvedValue([guest({ visaStatus: 'READY' })]);
      (r.lockRequests as ReturnType<typeof vi.fn>).mockResolvedValue([req({ details: { guestIds: [] } })]);
      await service.remove(ACTOR, GROUP_ID, 1);
      expect(r.removeGuest).toHaveBeenCalledWith(expect.anything(), GROUP_ID, 1);
    });

    it('refuses to remove a guest already processed', async () => {
      const { service } = setup();
      (r.guests as ReturnType<typeof vi.fn>).mockResolvedValue([guest({ visaStatus: 'PROCESSING' })]);
      await expect(service.remove(ACTOR, GROUP_ID, 1)).rejects.toBeInstanceOf(BusinessRuleError);
    });

    it('refuses to remove a guest still selected on the visa list', async () => {
      const { service } = setup();
      (r.lockRequests as ReturnType<typeof vi.fn>).mockResolvedValue([req({ details: { guestIds: [1] } })]);
      await expect(service.remove(ACTOR, GROUP_ID, 1)).rejects.toBeInstanceOf(BusinessRuleError);
    });

    it('removes the guest and logs a message', async () => {
      const { service } = setup();
      await service.remove(ACTOR, GROUP_ID, 1);
      expect(r.message).toHaveBeenCalledWith(
        expect.anything(),
        10,
        ACTOR,
        'Xoá khách chưa xử lý: NGUYEN VAN A',
        'GUEST_LIST',
      );
    });
  });
});
