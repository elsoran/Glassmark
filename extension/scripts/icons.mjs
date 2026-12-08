// Draws the toolbar icon (a glossy accent bead) as PNGs without dependencies.
import zlib from "node:zlib";

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf) {
  let c = -1;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

export function beadPNG(size) {
  const px = Buffer.alloc(size * (size * 4 + 1));
  const c = (size - 1) / 2;
  const r = size * 0.44;
  const accent = [0x2f, 0x80, 0xed];
  for (let y = 0; y < size; y++) {
    px[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - c, y - c);
      const i = y * (size * 4 + 1) + 1 + x * 4;
      const edge = Math.max(0, Math.min(1, r + 0.5 - d));
      if (edge <= 0) continue;
      const rim = d > r - Math.max(1, size * 0.07);
      // Vertical gloss: lighter at the top.
      const t = (y - (c - r)) / (2 * r);
      let col = accent.map((v) => Math.round(v + (255 - v) * Math.max(0, 0.45 - t) * 0.9));
      // Highlight dot at the top-left.
      const h = Math.hypot(x - (c - r * 0.4), y - (c - r * 0.45));
      if (h < r * 0.22) col = col.map((v) => Math.round(v + (255 - v) * (1 - h / (r * 0.22)) * 0.85));
      if (rim) col = [255, 255, 255];
      px[i] = col[0];
      px[i + 1] = col[1];
      px[i + 2] = col[2];
      px[i + 3] = Math.round(255 * edge);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(px)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
