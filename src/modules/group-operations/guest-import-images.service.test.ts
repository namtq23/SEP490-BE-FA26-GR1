import { describe, expect, it } from 'vitest';
import { validateImportImages } from './guest-import-images.service.js';
import { GuestImportInput } from './group-intake.schemas.js';
const photo = (size = 20) => ({
  name: 'passport.jpg',
  contentBase64: Buffer.concat([Buffer.from([255, 216, 255]), Buffer.alloc(size - 3)]).toString('base64'),
});
const rows = (images: object[]) =>
  GuestImportInput.parse({
    revision: 1,
    guests: images.map((image, i) => ({
      fullName: `GUEST ${'ABCDEFGHIJ'[i]}`,
      nationality: 'TW',
      images: image,
    })),
  }).guests;
describe('guest image import limits', () => {
  it('accepts separate passport and portrait JPEGs', () =>
    expect(() => validateImportImages(rows([{ passport: photo(), portrait: photo() }]))).not.toThrow());
  it('rejects invalid content, PNG and 2 MB images', () => {
    for (const image of [
      { name: 'x.jpg', contentBase64: 'AAAA' },
      { name: 'x.png', contentBase64: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).toString('base64') },
      photo(2097152),
    ])
      expect(() => validateImportImages(rows([{ passport: image }]))).toThrow();
  });
  it('bounds the combined image size', () =>
    expect(() =>
      validateImportImages(rows(Array.from({ length: 7 }, () => ({ passport: photo(1900000) })))),
    ).toThrow('12 MB'));
});
