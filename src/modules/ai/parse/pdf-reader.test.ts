import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { makePdf } from '../../../../test/helpers/pdf-fixtures.js';
import { decodePdf, readPdf } from './pdf-reader.js';
import { downscale, encodePng } from './png.js';

const itinerary = [
  'Tour Phu Quoc 5 ngay 4 dem cho doan 30 khach Dai Loan',
  'Ngay 1: Ha Noi - Phu Quoc, nhan phong khach san 5 sao',
  'Ngay 2: Cap treo Hon Thom, cong vien nuoc, Thi tran Dia Trung Hai',
];

describe('đọc PDF đối tác', () => {
  it('lấy chữ từng trang có chữ, ghi số trang, bỏ qua trang chỉ có ảnh khi đã đủ chữ', async () => {
    const pdf = makePdf([{ image: { width: 400, height: 560 } }, { text: itinerary }, { text: itinerary }]);
    const out = await readPdf(new Uint8Array(pdf), 8000);
    expect(out).toMatchObject({
      pages: 3,
      textPages: [2, 3],
      imageOnlyPages: [1],
      images: [],
      truncated: false,
    });
    expect(out.text).toContain('[Trang 2]');
    expect(out.text).toContain('Cap treo Hon Thom');
  });

  it('PDF scan (không có chữ) → ảnh trang đã thu nhỏ để model đọc', async () => {
    const pdf = makePdf([{ image: { width: 2000, height: 2800 } }, { image: { width: 100, height: 100 } }]);
    const out = await readPdf(new Uint8Array(pdf), 8000);
    expect(out.text).toBe('');
    expect(out.imagePages).toEqual([1]); // trang 2 ảnh quá nhỏ, không đọc
    expect(out.images[0]).toMatch(/^data:image\/png;base64,/);
    const png = Buffer.from(out.images[0]!.split(',')[1]!, 'base64');
    expect(png.readUInt32BE(16)).toBe(1097); // rộng thu về cạnh dài 1536
    expect(png.readUInt32BE(20)).toBe(1536);
  });

  it('cắt chữ theo giới hạn và báo truncated', async () => {
    const out = await readPdf(new Uint8Array(makePdf([{ text: itinerary }])), 50);
    expect(out.text).toHaveLength(50);
    expect(out.truncated).toBe(true);
  });

  it('từ chối file không phải PDF, rỗng hoặc quá 10 MB bằng 422', async () => {
    expect(() => decodePdf(Buffer.from('hello world').toString('base64'))).toThrow(/không phải PDF/);
    expect(() => decodePdf('')).toThrow(/rỗng/);
    expect(() => decodePdf(Buffer.alloc(11 * 1024 * 1024).toString('base64'))).toThrow(/10 MB/);
    const pdf = makePdf([{ text: itinerary }]);
    expect(decodePdf(`data:application/pdf;base64,${pdf.toString('base64')}`)).toHaveLength(pdf.length);
    await expect(readPdf(new Uint8Array(Buffer.from('%PDF-1.4 hỏng')), 8000)).rejects.toThrow(
      /Không mở được/,
    );
  });
});

describe('PNG tối giản', () => {
  it('thu nhỏ theo trung bình điểm ảnh và giữ ảnh nhỏ nguyên vẹn', () => {
    const img = { width: 4, height: 2, data: new Uint8Array(4 * 2 * 4).fill(200) };
    expect(downscale(img, 10)).toBe(img);
    const small = downscale(img, 2);
    expect([small.width, small.height]).toEqual([2, 1]);
    expect(small.data[0]).toBe(200);
  });

  it('mã hoá PNG RGB hợp lệ, nền trong suốt thành trắng', () => {
    const data = new Uint8Array([255, 0, 0, 255, 0, 0, 0, 0]);
    const png = encodePng({ width: 2, height: 1, data });
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(png.subarray(12, 16).toString()).toBe('IHDR');
    const idatLen = png.readUInt32BE(33);
    const raw = inflateSync(png.subarray(41, 41 + idatLen));
    expect([...raw]).toEqual([0, 255, 0, 0, 255, 255, 255]);
  });
});
