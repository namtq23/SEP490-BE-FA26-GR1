import { describe, expect, it, vi } from 'vitest';
import { UpstreamError, TooManyRequestsError, AppError } from '../../../shared/errors/index.js';
import { pickReasons, reasonsUserPrompt, writeReasons } from './suggestion-reasons.js';

describe('pickReasons', () => {
  it('chỉ giữ tourId có trong danh sách cho phép, bỏ id lạ', () => {
    const out = pickReasons(
      { candidates: [{ tourId: 1, reason: ' ok ', differences: [' a ', '  '] }, { tourId: 99, reason: 'x', differences: [] }] },
      [1, 2],
    );
    expect(out.size).toBe(1);
    expect(out.get(1)).toEqual({ reason: 'ok', differences: ['a'] });
    expect(out.has(99)).toBe(false);
  });

  it('bỏ qua tourId trùng (chỉ giữ lần xuất hiện đầu)', () => {
    const out = pickReasons(
      {
        candidates: [
          { tourId: 1, reason: 'first', differences: [] },
          { tourId: 1, reason: 'second', differences: [] },
        ],
      },
      [1],
    );
    expect(out.get(1)?.reason).toBe('first');
  });
});

describe('reasonsUserPrompt', () => {
  it('ghép yêu cầu và từng tour kèm dữ kiện/tài liệu', () => {
    const prompt = reasonsUserPrompt({
      request: 'YÊU CẦU X',
      tours: [{ tourId: 7, facts: 'facts-7', document: 'doc-7' }],
    });
    expect(prompt).toContain('YÊU CẦU X');
    expect(prompt).toContain('### tourId 7');
    expect(prompt).toContain('facts-7');
    expect(prompt).toContain('doc-7');
  });
});

describe('writeReasons', () => {
  const tours = [{ id: 1, facts: 'facts-1' }];

  it('trả Map rỗng khi không tour nào build được tài liệu, không gọi model', async () => {
    const core = { callModel: vi.fn() };
    const templateSource = { build: vi.fn().mockResolvedValue(null) };
    const out = await writeReasons(
      { db: {} as never, core, templateSource },
      { userId: 1, requestId: 2, request: 'req', tours },
    );
    expect(out.size).toBe(0);
    expect(core.callModel).not.toHaveBeenCalled();
  });

  it('gọi model với tài liệu đã build và trả lý do đã lọc theo tourId', async () => {
    const core = {
      callModel: vi.fn().mockResolvedValue({
        candidates: [{ tourId: 1, reason: 'Hợp yêu cầu', differences: ['Thiếu X'] }],
      }),
    };
    const templateSource = {
      build: vi.fn().mockResolvedValue({ sections: [{ text: 'đoạn 1' }, { text: 'đoạn 2' }] }),
    };
    const out = await writeReasons(
      { db: {} as never, core, templateSource },
      { userId: 1, requestId: 2, request: 'req', tours },
    );
    expect(core.callModel).toHaveBeenCalledTimes(1);
    expect(out.get(1)).toEqual({ reason: 'Hợp yêu cầu', differences: ['Thiếu X'] });
  });

  it('model lỗi 502 (UpstreamError) → trả Map rỗng, không throw', async () => {
    const core = { callModel: vi.fn().mockRejectedValue(new UpstreamError('model lỗi')) };
    const templateSource = { build: vi.fn().mockResolvedValue({ sections: [{ text: 'a' }] }) };
    const out = await writeReasons(
      { db: {} as never, core, templateSource },
      { userId: 1, requestId: 2, request: 'req', tours },
    );
    expect(out.size).toBe(0);
  });

  it('model lỗi 429 (TooManyRequestsError) → trả Map rỗng, không throw', async () => {
    const core = { callModel: vi.fn().mockRejectedValue(new TooManyRequestsError('hết hạn mức')) };
    const templateSource = { build: vi.fn().mockResolvedValue({ sections: [{ text: 'a' }] }) };
    const out = await writeReasons(
      { db: {} as never, core, templateSource },
      { userId: 1, requestId: 2, request: 'req', tours },
    );
    expect(out.size).toBe(0);
  });

  it('lỗi khác (không phải 502/429) được ném lại', async () => {
    const core = { callModel: vi.fn().mockRejectedValue(new AppError(400, 'VALIDATION_ERROR', 'bad')) };
    const templateSource = { build: vi.fn().mockResolvedValue({ sections: [{ text: 'a' }] }) };
    await expect(
      writeReasons(
        { db: {} as never, core, templateSource },
        { userId: 1, requestId: 2, request: 'req', tours },
      ),
    ).rejects.toThrow('bad');
  });
});
