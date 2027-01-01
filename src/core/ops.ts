import { clipRect, cloneBuf, fullRect, newBuf, type Buf, type Rect, type RGBA } from './pixels';
import { blendPixel } from './blend';
import { frameSize, type AnimMeta } from './animation';

// --- Sélections : un octet par pixel, 255 = sélectionné. ---
export type SelMode = 'replace' | 'add' | 'subtract';
export function combineSel(prev: Uint8Array | null, next: Uint8Array, mode: SelMode): Uint8Array | null {
  const out = next.slice();
  if (prev && mode !== 'replace') for (let i = 0; i < out.length; i++) out[i] = mode === 'add' ? Math.max(prev[i], next[i]) : prev[i] && !next[i] ? 255 : 0;
  else if (mode === 'subtract') return null;
  return out.some(Boolean) ? out : null;
}
export function rectSel(w: number, h: number, r: Rect): Uint8Array {
  const m = new Uint8Array(w * h), c = clipRect(r, { x: 0, y: 0, w, h });
  for (let y = c.y; y < c.y + c.h; y++) m.fill(255, y * w + c.x, y * w + c.x + c.w);
  return m;
}
export function polySel(w: number, h: number, pts: [number, number][]): Uint8Array {
  const m = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const cy = y + 0.5, xs: number[] = [];
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if (yi > cy !== yj > cy) xs.push(xi + ((cy - yi) * (xj - xi)) / (yj - yi));
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.max(0, Math.ceil(xs[i] - 0.5)); x + 0.5 < xs[i + 1] && x < w; x++) m[y * w + x] = 255;
  }
  // Un lasso très fin sélectionne au moins les pixels survolés.
  for (const [x, y] of pts) if (x >= 0 && y >= 0 && x < w && y < h) m[Math.floor(y) * w + Math.floor(x)] = 255;
  return m;
}
export const invertSel = (m: Uint8Array) => m.map((v) => 255 - v);
export function selBounds(m: Uint8Array, w: number): Rect | null {
  let x0 = w, y0 = Infinity, x1 = -1, y1 = -1;
  for (let i = 0; i < m.length; i++) if (m[i]) { const x = i % w, y = (i / w) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = y; }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// --- Remplissage ---
export function floodMask(b: Buf, x: number, y: number, tol: number, contiguous: boolean, clip: Rect): Uint8Array {
  const m = new Uint8Array(b.w * b.h), d = b.data, c = clipRect(clip, fullRect(b));
  if (x < c.x || y < c.y || x >= c.x + c.w || y >= c.y + c.h) return m;
  const s = (y * b.w + x) * 4, [r0, g0, b0, a0] = [d[s], d[s + 1], d[s + 2], d[s + 3]];
  const t = tol * 255;
  const same = (k: number) => {
    const i = k * 4;
    if (!a0 && !d[i + 3]) return true;
    return Math.abs(d[i + 3] - a0) <= t && Math.abs(d[i] - r0) <= t && Math.abs(d[i + 1] - g0) <= t && Math.abs(d[i + 2] - b0) <= t;
  };
  if (!contiguous) {
    for (let j = c.y; j < c.y + c.h; j++) for (let i = c.x; i < c.x + c.w; i++) if (same(j * b.w + i)) m[j * b.w + i] = 255;
    return m;
  }
  const st = [y * b.w + x];
  m[st[0]] = 255;
  while (st.length) {
    const k = st.pop()!, kx = k % b.w, ky = (k / b.w) | 0;
    const go = (ok: boolean, n: number) => { if (ok && !m[n] && same(n)) { m[n] = 255; st.push(n); } };
    go(kx > c.x, k - 1); go(kx < c.x + c.w - 1, k + 1); go(ky > c.y, k - b.w); go(ky < c.y + c.h - 1, k + b.w);
  }
  return m;
}
/** Peint `color(x, y)` là où `mask` est actif. Modifie `dst` en place. */
export function paintMask(dst: Buf, mask: (k: number) => number, color: (x: number, y: number) => RGBA, r: Rect, alphaLock: boolean, isMask = false) {
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
    const k = y * dst.w + x, m = mask(k) / 255;
    if (!m) continue;
    const i = k * 4, a0 = dst.data[i + 3];
    if (alphaLock && !a0) continue;
    const c = color(x, y);
    if (isMask) c[0] = c[1] = c[2] = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
    if (!(c[3] * m)) continue;
    blendPixel(dst.data, i, c[0], c[1], c[2], (c[3] / 255) * m, 'normal');
    if (alphaLock) dst.data[i + 3] = a0;
  }
  dst.rev++;
}
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export function gradientColor(a: [number, number], b: [number, number], c0: RGBA, c1: RGBA, kind: 'linear' | 'radial', dither: boolean) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1;
  return (x: number, y: number): RGBA => {
    const px = x + 0.5 - a[0], py = y + 0.5 - a[1];
    let t = Math.min(1, Math.max(0, kind === 'linear' ? (px * dx + py * dy) / L : Math.hypot(px, py) / Math.sqrt(L)));
    if (dither) t = t > (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16 ? 1 : 0;
    // Mélange pondéré par l'alpha pour éviter une frange sombre vers le transparent.
    const al = c0[3] + (c1[3] - c0[3]) * t, w1 = al ? (c1[3] * t) / al : 0;
    return [c0[0] + (c1[0] - c0[0]) * w1, c0[1] + (c1[1] - c0[1]) * w1, c0[2] + (c1[2] - c0[2]) * w1, al];
  };
}

// --- Déplacement et transformation ---
export function shiftBuf(src: Buf, dx: number, dy: number, region: Rect, wrap: boolean): Buf {
  const out = cloneBuf(src), { x: rx, y: ry, w, h } = region;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let sx = x - dx, sy = y - dy;
    const o = ((ry + y) * src.w + rx + x) * 4;
    if (wrap) { sx = ((sx % w) + w) % w; sy = ((sy % h) + h) % h; }
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) out.data.fill(0, o, o + 4);
    else { const s = ((ry + sy) * src.w + rx + sx) * 4; out.data.set(src.data.subarray(s, s + 4), o); }
  }
  return out;
}
export interface Float {
  /** Calque d'où la pièce a été retirée. */
  base: Buf;
  piece: Buf;
  cx: number; cy: number; sx: number; sy: number; rot: number;
  smooth: boolean;
}
export function liftSelection(src: Buf, sel: Uint8Array | null, region: Rect): Float | null {
  let b = sel ? selBounds(sel, src.w) : null;
  if (!sel) {
    const m = new Uint8Array(src.w * src.h);
    for (let y = region.y; y < region.y + region.h; y++) for (let x = region.x; x < region.x + region.w; x++) if (src.data[(y * src.w + x) * 4 + 3]) m[y * src.w + x] = 255;
    b = selBounds(m, src.w);
  }
  if (!b) return null;
  const base = cloneBuf(src), piece = newBuf(b.w, b.h);
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
    const k = (b.y + y) * src.w + b.x + x;
    if (sel && !sel[k]) continue;
    piece.data.set(src.data.subarray(k * 4, k * 4 + 4), (y * b.w + x) * 4);
    base.data.fill(0, k * 4, k * 4 + 4);
  }
  return { base, piece, cx: b.x + b.w / 2, cy: b.y + b.h / 2, sx: 1, sy: 1, rot: 0, smooth: false };
}
export function floatCorners(f: Float): [number, number][] {
  const c = Math.cos(f.rot), s = Math.sin(f.rot), w = (f.piece.w * f.sx) / 2, h = (f.piece.h * f.sy) / 2;
  return [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => [f.cx + x * c - y * s, f.cy + x * s + y * c]);
}
export function renderFloat(f: Float, clip: Rect): Buf {
  const out = cloneBuf(f.base), P = f.piece, c = Math.cos(f.rot), s = Math.sin(f.rot);
  const pts = floatCorners(f), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.floor(Math.min(...xs)) - 1, y0 = Math.floor(Math.min(...ys)) - 1;
  const r = clipRect({ x: x0, y: y0, w: Math.ceil(Math.max(...xs)) + 1 - x0, h: Math.ceil(Math.max(...ys)) + 1 - y0 }, clipRect(clip, fullRect(out)));
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= P.w || y >= P.h ? -1 : (y * P.w + x) * 4);
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
    const dx = x + 0.5 - f.cx, dy = y + 0.5 - f.cy;
    const u = (dx * c + dy * s) / f.sx + P.w / 2, v = (dy * c - dx * s) / f.sy + P.h / 2;
    const o = (y * out.w + x) * 4;
    if (!f.smooth) {
      const i = at(Math.floor(u + 1e-7), Math.floor(v + 1e-7));
      if (i >= 0 && P.data[i + 3]) blendPixel(out.data, o, P.data[i], P.data[i + 1], P.data[i + 2], P.data[i + 3] / 255, 'normal');
      continue;
    }
    const fx = Math.floor(u - 0.5), fy = Math.floor(v - 0.5), tx = u - 0.5 - fx, ty = v - 0.5 - fy;
    let R = 0, G = 0, B = 0, A = 0;
    for (const [qx, qy, k] of [[0, 0, (1 - tx) * (1 - ty)], [1, 0, tx * (1 - ty)], [0, 1, (1 - tx) * ty], [1, 1, tx * ty]]) {
      const i = at(fx + qx, fy + qy);
      if (i < 0) continue;
      const a = P.data[i + 3] * k;
      R += P.data[i] * a; G += P.data[i + 1] * a; B += P.data[i + 2] * a; A += a;
    }
    if (A > 0.5) blendPixel(out.data, o, R / A, G / A, B / A, A / 255, 'normal');
  }
  return out;
}
export function flipBuf(src: Buf, axis: 'h' | 'v', region: Rect): Buf {
  const out = cloneBuf(src), { x: rx, y: ry, w, h } = region;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = ((ry + (axis === 'v' ? h - 1 - y : y)) * src.w + rx + (axis === 'h' ? w - 1 - x : x)) * 4;
    out.data.set(src.data.subarray(s, s + 4), ((ry + y) * src.w + rx + x) * 4);
  }
  return out;
}

// --- Redimensionnement ---
export const INTERPOLATIONS = { nearest: 'Pixel art (plus proche)', bilinear: 'Bilinéaire (lisse)', area: 'Moyenne (réduction nette)' } as const;
export type Interp = keyof typeof INTERPOLATIONS;
function resizePlain(src: Buf, w: number, h: number, mode: Interp): Buf {
  const out = newBuf(w, h), s = src.data, kx = src.w / w, ky = src.h / h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4;
    if (mode === 'nearest') {
      const i = (Math.min(src.h - 1, Math.floor((y + 0.5) * ky)) * src.w + Math.min(src.w - 1, Math.floor((x + 0.5) * kx))) * 4;
      out.data.set(s.subarray(i, i + 4), o);
      continue;
    }
    // Moyenne pondérée par l'alpha ; le bilinéaire est une fenêtre triangulaire d'un pixel source.
    let R = 0, G = 0, B = 0, A = 0, W = 0;
    const add = (sx: number, sy: number, k: number) => {
      const i = (Math.min(src.h - 1, Math.max(0, sy)) * src.w + Math.min(src.w - 1, Math.max(0, sx))) * 4, a = s[i + 3] * k;
      R += s[i] * a; G += s[i + 1] * a; B += s[i + 2] * a; A += a; W += k;
    };
    if (mode === 'bilinear') {
      const u = (x + 0.5) * kx - 0.5, v = (y + 0.5) * ky - 0.5, x0 = Math.floor(u), y0 = Math.floor(v), tx = u - x0, ty = v - y0;
      add(x0, y0, (1 - tx) * (1 - ty)); add(x0 + 1, y0, tx * (1 - ty)); add(x0, y0 + 1, (1 - tx) * ty); add(x0 + 1, y0 + 1, tx * ty);
    } else {
      const u0 = x * kx, u1 = u0 + kx, v0 = y * ky, v1 = v0 + ky;
      for (let sy = Math.floor(v0); sy < v1 - 1e-9; sy++) for (let sx = Math.floor(u0); sx < u1 - 1e-9; sx++)
        add(sx, sy, (Math.min(u1, sx + 1) - Math.max(u0, sx)) * (Math.min(v1, sy + 1) - Math.max(v0, sy)));
    }
    if (A > 0) { out.data[o] = R / A; out.data[o + 1] = G / A; out.data[o + 2] = B / A; out.data[o + 3] = A / W; }
  }
  return out;
}
/** Redimensionne image par image pour que les animations ne bavent pas d'une image sur l'autre. */
export function resizeBuf(src: Buf, w: number, h: number, mode: Interp, frames = 1): Buf {
  if (frames <= 1) return resizePlain(src, w, h, mode);
  const sh = src.h / frames, dh = h / frames, out = newBuf(w, h);
  for (let f = 0; f < frames; f++) {
    const part = newBuf(src.w, sh, src.data.slice(f * sh * src.w * 4, (f + 1) * sh * src.w * 4));
    out.data.set(resizePlain(part, w, dh, mode).data, f * dh * w * 4);
  }
  return out;
}
export const RESOLUTIONS = [16, 28, 32, 64, 128, 256, 512, 1024];
export interface SizeIssue { level: 'error' | 'warn'; text: string }
/** Vérifie des dimensions selon la famille de texture. `ref` : dimensions d'origine si connues. */
export function checkSize(path: string, w: number, h: number, anim: AnimMeta | null, ref?: { w: number; h: number } | null): SizeIssue[] {
  const out: SizeIssue[] = [];
  const atlas = /\/textures\/(block|item|particle)\//.test(path);
  const { fw, fh } = frameSize(w, h, anim);
  if (w < 1 || h < 1 || w > 4096 || h > 32768) out.push({ level: 'error', text: `Dimensions hors limites (${w}×${h}).` });
  if (anim && (h % fh || w % fw)) out.push({ level: 'error', text: `La bande d’animation (${h} px) n’est pas un multiple de ${fh} px.` });
  if (/\/textures\/block\//.test(path)) {
    if (!anim && h > w && h % w === 0) out.push({ level: 'warn', text: 'Texture en bande sans animation : elle sera écrasée en jeu. Activez l’animation ou rendez-la carrée.' });
    else if (fw !== fh && !anim && !(ref && ref.w * h === ref.h * w)) out.push({ level: 'warn', text: 'Une texture de bloc est normalement carrée.' });
  }
  if (atlas && !(h > w && h % w === 0 && !anim) && (fw & (fw - 1) || fh & (fh - 1))) out.push({ level: 'warn', text: `${fw}×${fh} n’est pas une puissance de 2 : Minecraft réduira le niveau de mipmaps de tout le pack.` });
  if (!atlas && ref && ref.w * h !== ref.h * w) out.push({ level: 'error', text: `Les proportions doivent rester ${ref.w}:${ref.h} : le modèle du jeu lit des zones fixes.` });
  if (Math.max(fw, fh) > 1024) out.push({ level: 'warn', text: 'Au-delà de 1024 px, l’atlas peut dépasser la mémoire de certaines cartes graphiques.' });
  return out;
}

/** Réglages du calque : flou en pixels, teinte en degrés, le reste en facteurs (1 = inchangé). */
/** Multiplie les couleurs par une teinte, sans toucher à l'opacité. */
export function tintBuf(b: Buf, [r, g, k]: [number, number, number]): Buf { const o = cloneBuf(b); for (let i = 0; i < o.data.length; i += 4) { o.data[i] *= r; o.data[i + 1] *= g; o.data[i + 2] *= k; } return o; }
export interface Adjust { blur: number; hue: number; sat: number; bri: number; con: number }
export const NO_ADJUST: Adjust = { blur: 0, hue: 0, sat: 1, bri: 1, con: 1 };
/** Applique les réglages à `r`, limités à la sélection. Le flou ne mélange jamais deux zones voisines de la texture. */
export function adjustBuf(src: Buf, a: Adjust, r: Rect, sel: Uint8Array | null): Uint8ClampedArray {
  const out = src.data.slice(), { w } = src, n = r.w * r.h;
  const px = new Float32Array(n * 4);
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const i = ((y + r.y) * w + x + r.x) * 4, o = (y * r.w + x) * 4, al = src.data[i + 3];
    px[o] = src.data[i] * al; px[o + 1] = src.data[i + 1] * al; px[o + 2] = src.data[i + 2] * al; px[o + 3] = al;
  }
  if (a.blur > 0) {
    const R = Math.ceil(a.blur * 2), K = Array.from({ length: 2 * R + 1 }, (_, i) => Math.exp(-((i - R) ** 2) / (2 * a.blur * a.blur))), sum = K.reduce((s, v) => s + v, 0), tmp = new Float32Array(n * 4);
    const pass = (from: Float32Array, to: Float32Array, len: number, lines: number, step: number, next: number) => {
      for (let l = 0; l < lines; l++) for (let p = 0; p < len; p++) for (let c = 0; c < 4; c++) {
        let v = 0;
        for (let k = -R; k <= R; k++) v += from[(l * next + Math.min(len - 1, Math.max(0, p + k)) * step) * 4 + c] * K[k + R];
        to[(l * next + p * step) * 4 + c] = v / sum;
      }
    };
    pass(px, tmp, r.w, r.h, 1, r.w);
    pass(tmp, px, r.h, r.w, r.w, 1);
  }
  // Rotation de teinte à luminance constante, comme le filtre CSS hue-rotate.
  const h = (a.hue * Math.PI) / 180, c = Math.cos(h), s = Math.sin(h);
  const H = [0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928, 0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283, 0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072];
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const k = (y + r.y) * w + x + r.x, i = k * 4, o = (y * r.w + x) * 4, al = px[o + 3], m = sel ? sel[k] / 255 : 1;
    if (!al || !m) continue;
    let R = px[o] / al, G = px[o + 1] / al, B = px[o + 2] / al;
    if (a.hue) [R, G, B] = [H[0] * R + H[1] * G + H[2] * B, H[3] * R + H[4] * G + H[5] * B, H[6] * R + H[7] * G + H[8] * B];
    const L = 0.2126 * R + 0.7152 * G + 0.0722 * B, f = (v: number) => ((L + (v - L) * a.sat) * a.bri - 127.5) * a.con + 127.5;
    const a1 = src.data[i + 3] + (al - src.data[i + 3]) * m, a0 = src.data[i + 3];
    [R, G, B].forEach((v, j) => { out[i + j] = a1 ? (src.data[i + j] * a0 * (1 - m) + Math.min(255, Math.max(0, f(v))) * al * m) / a1 : 0; });
    out[i + 3] = a1;
  }
  return out;
}
