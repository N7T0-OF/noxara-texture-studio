/** Tampon RGBA 8 bits, alpha non prémultiplié : aucune perte sur les pixels transparents. */
export interface Buf {
  id: string;
  w: number;
  h: number;
  data: Uint8ClampedArray;
  /** Incrémenté à chaque écriture : sert à la sauvegarde incrémentale. */
  rev: number;
}
export interface Rect { x: number; y: number; w: number; h: number }
export type RGBA = [number, number, number, number];

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function newBuf(w: number, h: number, data?: Uint8ClampedArray): Buf {
  return { id: uid(), w, h, data: data ?? new Uint8ClampedArray(w * h * 4), rev: 0 };
}
export const cloneBuf = (b: Buf): Buf => newBuf(b.w, b.h, b.data.slice());
export const fullRect = (b: { w: number; h: number }): Rect => ({ x: 0, y: 0, w: b.w, h: b.h });

export function filledBuf(w: number, h: number, c: RGBA): Buf {
  const b = newBuf(w, h);
  for (let i = 0; i < b.data.length; i += 4) b.data.set(c, i);
  return b;
}

export function clipRect(r: Rect, c: Rect): Rect {
  const x = Math.max(r.x, c.x), y = Math.max(r.y, c.y);
  return { x, y, w: Math.max(0, Math.min(r.x + r.w, c.x + c.w) - x), h: Math.max(0, Math.min(r.y + r.h, c.y + c.h) - y) };
}
export function unionRect(a: Rect | null, b: Rect): Rect {
  if (!a || a.w <= 0 || a.h <= 0) return { ...b };
  if (b.w <= 0 || b.h <= 0) return a;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}
export function readRect(b: Buf, r: Rect): Uint8ClampedArray {
  const out = new Uint8ClampedArray(r.w * r.h * 4);
  for (let y = 0; y < r.h; y++) {
    const s = ((r.y + y) * b.w + r.x) * 4;
    out.set(b.data.subarray(s, s + r.w * 4), y * r.w * 4);
  }
  return out;
}
export function writeRect(b: Buf, r: Rect, px: Uint8ClampedArray) {
  for (let y = 0; y < r.h; y++) b.data.set(px.subarray(y * r.w * 4, (y + 1) * r.w * 4), ((r.y + y) * b.w + r.x) * 4);
  b.rev++;
}
export function getPx(b: Buf, x: number, y: number): RGBA {
  const i = (y * b.w + x) * 4;
  return [b.data[i], b.data[i + 1], b.data[i + 2], b.data[i + 3]];
}
export function setPx(b: Buf, x: number, y: number, c: RGBA) {
  b.data.set(c, (y * b.w + x) * 4);
  b.rev++;
}
export const u32 = (b: { data: Uint8ClampedArray }) => new Uint32Array(b.data.buffer, b.data.byteOffset, b.data.length >> 2);

/** Plus petit rectangle contenant des octets non nuls. */
export function contentRect(b: Buf): Rect | null {
  const px = u32(b);
  let x0 = b.w, y0 = b.h, x1 = -1, y1 = -1;
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (px[y * b.w + x]) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    y1 = y;
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
/** Empreinte FNV-1a : sert à savoir si une texture diffère de sa source. */
export function hashBuf(b: { w: number; h: number; data: Uint8ClampedArray }): string {
  const px = u32(b);
  let h = 0x811c9dc5 ^ (b.w * 73856093) ^ b.h;
  for (let i = 0; i < px.length; i++) h = Math.imul(h ^ px[i], 16777619) ^ (h >>> 15);
  return (h >>> 0).toString(16);
}

export function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace('#', '');
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  const n = parseInt(h, 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const rgbToHex = (r: number, g: number, b: number) => '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
export function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [((h * 60) + 360) % 360, mx ? d / mx : 0, mx];
}
export function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const f = (n: number) => { const k = (n + h / 60) % 6; return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))); };
  return [f(5), f(3), f(1)];
}
