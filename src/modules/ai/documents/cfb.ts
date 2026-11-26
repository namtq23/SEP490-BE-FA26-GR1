/**
 * Đọc file Compound File Binary (OLE2) — vỏ chứa của Word 97–2003 (.doc). Chỉ đọc luồng theo tên, không ghi.
 * Đặc tả: [MS-CFB]. Không dùng thư viện ngoài.
 */
const SIGNATURE = 'd0cf11e0a1b11ae1';
const FREE = 0xffffffff;
const END_OF_CHAIN = 0xfffffffe;

export const isCfb = (buf: Buffer) => buf.length >= 512 && buf.subarray(0, 8).toString('hex') === SIGNATURE;

export interface CfbFile {
  /** Nội dung luồng theo tên (vd "WordDocument", "1Table"); không có thì undefined. */
  stream(name: string): Buffer | undefined;
}

export function openCfb(buf: Buffer): CfbFile {
  if (!isCfb(buf)) throw new Error('not a CFB file');
  const sectorSize = 1 << buf.readUInt16LE(0x1e);
  const miniSectorSize = 1 << buf.readUInt16LE(0x20);
  const firstDirSector = buf.readUInt32LE(0x30);
  const miniCutoff = buf.readUInt32LE(0x38);
  const firstMiniFat = buf.readUInt32LE(0x3c);
  const firstDifat = buf.readUInt32LE(0x44);
  const difatCount = buf.readUInt32LE(0x48);
  const sectorOffset = (id: number) => (id + 1) * sectorSize;
  const perSector = sectorSize / 4;

  // DIFAT: 109 mục trong header + các sector DIFAT nối tiếp → danh sách sector FAT.
  const fatSectors: number[] = [];
  for (let i = 0; i < 109; i++) {
    const id = buf.readUInt32LE(0x4c + i * 4);
    if (id !== FREE) fatSectors.push(id);
  }
  let difat = firstDifat;
  for (let n = 0; n < difatCount && difat !== END_OF_CHAIN && difat !== FREE; n++) {
    const base = sectorOffset(difat);
    for (let i = 0; i < perSector - 1; i++) {
      const id = buf.readUInt32LE(base + i * 4);
      if (id !== FREE) fatSectors.push(id);
    }
    difat = buf.readUInt32LE(base + (perSector - 1) * 4);
  }
  const fat: number[] = [];
  for (const s of fatSectors) {
    const base = sectorOffset(s);
    if (base + sectorSize > buf.length) break;
    for (let i = 0; i < perSector; i++) fat.push(buf.readUInt32LE(base + i * 4));
  }

  const chain = (start: number, next: number[]) => {
    const out: number[] = [];
    const seen = new Set<number>();
    for (
      let id = start;
      id !== END_OF_CHAIN && id !== FREE && id < next.length && !seen.has(id);
      id = next[id]!
    ) {
      seen.add(id);
      out.push(id);
    }
    return out;
  };
  const readChain = (start: number) =>
    Buffer.concat(
      chain(start, fat).map((id) => buf.subarray(sectorOffset(id), sectorOffset(id) + sectorSize)),
    );

  // Thư mục: mỗi mục 128 byte (tên UTF-16LE, loại, sector đầu, kích thước).
  const dir = readChain(firstDirSector);
  const entries: { name: string; type: number; start: number; size: number }[] = [];
  for (let off = 0; off + 128 <= dir.length; off += 128) {
    const nameLen = dir.readUInt16LE(off + 0x40);
    const name = dir.subarray(off, off + Math.max(0, nameLen - 2)).toString('utf16le');
    entries.push({
      name,
      type: dir[off + 0x42]!,
      start: dir.readUInt32LE(off + 0x74),
      size: dir.readUInt32LE(off + 0x78),
    });
  }
  const root = entries[0];
  const miniStream = root ? readChain(root.start) : Buffer.alloc(0);
  const miniFat: number[] = [];
  const miniFatBuf = firstMiniFat === END_OF_CHAIN ? Buffer.alloc(0) : readChain(firstMiniFat);
  for (let i = 0; i + 4 <= miniFatBuf.length; i += 4) miniFat.push(miniFatBuf.readUInt32LE(i));

  return {
    stream(name) {
      const e = entries.find((x) => x.type === 2 && x.name === name);
      if (!e) return undefined;
      if (e.size < miniCutoff) {
        const parts = chain(e.start, miniFat).map((id) =>
          miniStream.subarray(id * miniSectorSize, (id + 1) * miniSectorSize),
        );
        return Buffer.concat(parts).subarray(0, e.size);
      }
      return readChain(e.start).subarray(0, e.size);
    },
  };
}
