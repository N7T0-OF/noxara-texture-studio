import { unzlibSync, zlibSync } from 'fflate';
import { newBuf, type Buf } from './pixels';

/*
 * Codec PNG maison : passer par un canvas prémultiplie l'alpha et détruit la couleur des
 * pixels transparents, or Minecraft et les shaders s'en servent (cartes _s, _n, overlays).
 */
const SIG = [137, 80, 78, 71, 13, 10, 26, 10];
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; }
  return t;
})();
const crc32 = (b: Uint8Array) => { let c = ~0; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
const be32 = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;

export const isPng = (b: Uint8Array) => b.length > 24 && SIG.every((v, i) => b[i] === v);
export function pngSize(b: Uint8Array): { w: number; h: number } | null {
  return isPng(b) ? { w: be32(b, 16), h: be32(b, 20) } : null;
}

export function decodePNG(b: Uint8Array): Buf {
  if (!isPng(b)) throw new Error('Ce fichier n’est pas un PNG valide.');
  let w = 0, h = 0, depth = 8, type = 6, lace = 0;
  let plte: Uint8Array | null = null, trns: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  for (let o = 8; o + 8 <= b.length;) {
    const len = be32(b, o), name = String.fromCharCode(b[o + 4], b[o + 5], b[o + 6], b[o + 7]);
    const d = b.subarray(o + 8, o + 8 + len);
    if (name === 'IHDR') { w = be32(d, 0); h = be32(d, 4); depth = d[8]; type = d[9]; lace = d[12]; }
    else if (name === 'PLTE') plte = d;
    else if (name === 'tRNS') trns = d;
    else if (name === 'IDAT') idat.push(d);
    else if (name === 'IEND') break;
    o += 12 + len;
  }
  if (!w || !h || w > 16384 || h > 65536 || w * h > 1 << 27) throw new Error(`Dimensions PNG non prises en charge (${w}×${h}).`);
  const z = new Uint8Array(idat.reduce((s, d) => s + d.length, 0));
  idat.reduce((o, d) => (z.set(d, o), o + d.length), 0);
  const raw = unzlibSync(z);
  const ch = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[type];
  if (!ch) throw new Error('Type de couleur PNG inconnu.');
  const bpp = Math.max(1, (ch * depth) >> 3);
  const out = newBuf(w, h);
  const px = out.data;
  const max = (1 << Math.min(depth, 8)) - 1;
  let pos = 0;

  const pass = (x0: number, y0: number, dx: number, dy: number) => {
    const pw = Math.ceil((w - x0) / dx), ph = Math.ceil((h - y0) / dy);
    if (pw <= 0 || ph <= 0) return;
    const stride = Math.ceil((pw * ch * depth) / 8);
    let prev = new Uint8Array(stride);
    for (let y = 0; y < ph; y++) {
      const f = raw[pos++];
      const line = raw.slice(pos, pos + stride);
      pos += stride;
      for (let i = 0; i < stride; i++) {
        const a = i >= bpp ? line[i - bpp] : 0, u = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
        if (f === 1) line[i] += a;
        else if (f === 2) line[i] += u;
        else if (f === 3) line[i] += (a + u) >> 1;
        else if (f === 4) {
          const p = a + u - c, pa = Math.abs(p - a), pb = Math.abs(p - u), pc = Math.abs(p - c);
          line[i] += pa <= pb && pa <= pc ? a : pb <= pc ? u : c;
        }
      }
      prev = line;
      const s = (i: number) => {
        if (depth === 8) return line[i];
        if (depth === 16) return line[i * 2];
        return (line[(i * depth) >> 3] >> (8 - depth - ((i * depth) & 7))) & max;
      };
      const s16 = (i: number) => (depth === 16 ? (line[i * 2] << 8) | line[i * 2 + 1] : s(i));
      for (let x = 0; x < pw; x++) {
        const o = ((y0 + y * dy) * w + x0 + x * dx) * 4;
        if (type === 3) {
          const k = s(x);
          px[o] = plte?.[k * 3] ?? 0; px[o + 1] = plte?.[k * 3 + 1] ?? 0; px[o + 2] = plte?.[k * 3 + 2] ?? 0;
          px[o + 3] = trns && k < trns.length ? trns[k] : 255;
        } else if (type === 0 || type === 4) {
          const g = (s(x * ch) * 255) / max;
          px[o] = px[o + 1] = px[o + 2] = g;
          px[o + 3] = type === 4 ? s(x * 2 + 1) : trns && s16(x) === ((trns[0] << 8) | trns[1]) ? 0 : 255;
        } else {
          px[o] = s(x * ch); px[o + 1] = s(x * ch + 1); px[o + 2] = s(x * ch + 2);
          px[o + 3] = type === 6 ? s(x * 4 + 3)
            : trns && [0, 1, 2].every((c) => s16(x * 3 + c) === ((trns![c * 2] << 8) | trns![c * 2 + 1])) ? 0 : 255;
        }
      }
    }
  };
  if (lace) for (const [a, c, e, g] of [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] as const) pass(a, c, e, g);
  else pass(0, 0, 1, 1);
  return out;
}

export function encodePNG(b: { w: number; h: number; data: Uint8ClampedArray }, level: 1 | 6 | 9 = 6): Uint8Array {
  const { w, h, data } = b, st = w * 4;
  const raw = new Uint8Array((st + 1) * h);
  const line = new Uint8Array(st);
  for (let y = 0; y < h; y++) {
    const s = y * st, o = y * (st + 1);
    let best = Infinity;
    for (const f of y ? [0, 1, 2] : [0, 1]) {
      let sum = 0;
      for (let i = 0; i < st; i++) {
        const v = (data[s + i] - (f === 1 ? (i >= 4 ? data[s + i - 4] : 0) : f === 2 ? data[s + i - st] : 0)) & 255;
        line[i] = v;
        sum += v < 128 ? v : 256 - v;
      }
      if (sum < best) { best = sum; raw[o] = f; raw.set(line, o + 1); }
    }
  }
  const z = zlibSync(raw, { level });
  const out = new Uint8Array(8 + 25 + 12 + z.length + 12);
  const dv = new DataView(out.buffer);
  out.set(SIG);
  let p = 8;
  const chunk = (name: string, d: Uint8Array) => {
    dv.setUint32(p, d.length);
    for (let i = 0; i < 4; i++) out[p + 4 + i] = name.charCodeAt(i);
    out.set(d, p + 8);
    dv.setUint32(p + 8 + d.length, crc32(out.subarray(p + 4, p + 8 + d.length)));
    p += 12 + d.length;
  };
  const ihdr = new Uint8Array(13);
  new DataView(ihdr.buffer).setUint32(0, w);
  new DataView(ihdr.buffer).setUint32(4, h);
  ihdr[8] = 8; ihdr[9] = 6;
  chunk('IHDR', ihdr);
  chunk('IDAT', z);
  chunk('IEND', new Uint8Array(0));
  return out;
}
