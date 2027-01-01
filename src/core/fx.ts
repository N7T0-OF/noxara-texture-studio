import { cloneBuf, newBuf, type Buf, type Rect } from './pixels';

/*
 * Effets locaux sur une texture. Chacun rend une copie limitée à `r` (l'image d'animation en cours)
 * et à la sélection ; aucun ne fait appel à un service extérieur.
 */
export type RGB = [number, number, number];
type Sel = Uint8Array | null | undefined;
const each = (b: Buf, r: Rect, sel: Sel, fn: (i: number, x: number, y: number) => void) => { for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) { const k = y * b.w + x; if (!sel || sel[k]) fn(k * 4, x, y); } };
/** Écart perçu entre deux couleurs : pondération « redmean », proche de l'œil pour un coût minime. */
export function dist(a: ArrayLike<number>, b: ArrayLike<number>, i = 0, j = 0): number {
  const m = (a[i] + b[j]) / 2, r = a[i] - b[j], g = a[i + 1] - b[j + 1], c = a[i + 2] - b[j + 2];
  return Math.sqrt((2 + m / 256) * r * r + 4 * g * g + (2 + (255 - m) / 256) * c * c);
}
export const MAX_DIST = 765;
const nearest = (p: RGB[], c: ArrayLike<number>, i = 0) => { let best = 0, d = Infinity; p.forEach((q, k) => { const e = dist(c, q, i); if (e < d) { d = e; best = k; } }); return best; };

/** Couleurs opaques et leur nombre de pixels, la plus fréquente d'abord. */
export function histogram(b: Buf, r: Rect, sel?: Sel): [RGB, number][] {
  const m = new Map<number, number>();
  each(b, r, sel, (i) => { if (b.data[i + 3] > 127) { const k = (b.data[i] << 16) | (b.data[i + 1] << 8) | b.data[i + 2]; m.set(k, (m.get(k) ?? 0) + 1); } });
  return [...m].sort((a, c) => c[1] - a[1]).map(([k, n]) => [[k >> 16, (k >> 8) & 255, k & 255], n]);
}
/** Palette de `n` couleurs : coupe médiane, puis quelques passes de recentrage. Déterministe. */
export function makePalette(h: [RGB, number][], n: number): RGB[] {
  if (h.length <= n) return h.map((e) => e[0]);
  const boxes: [RGB, number][][] = [h];
  const span = (b: [RGB, number][]) => { let best = 0, ax = 0; for (let c = 0; c < 3; c++) { let lo = 255, hi = 0; for (const [p] of b) { lo = Math.min(lo, p[c]); hi = Math.max(hi, p[c]); } if (hi - lo > best) { best = hi - lo; ax = c; } } return [best, ax] as const; };
  while (boxes.length < n) {
    let at = -1, max = 0;
    boxes.forEach((b, i) => { if (b.length < 2) return; const s = span(b)[0] * Math.sqrt(b.reduce((t, e) => t + e[1], 0)); if (s > max) { max = s; at = i; } });
    if (at < 0) break;
    const b = boxes[at], ax = span(b)[1], l = [...b].sort((p, q) => p[0][ax] - q[0][ax]), half = l.reduce((t, e) => t + e[1], 0) / 2;
    let t = 0, k = 0;
    while (k < l.length - 1 && (t += l[k][1]) < half) k++;
    k = Math.min(l.length - 1, Math.max(1, k + (t <= half ? 1 : 0)));
    boxes.splice(at, 1, l.slice(0, k), l.slice(k));
  }
  const mean = (b: [RGB, number][]): RGB => { const s = [0, 0, 0]; let w = 0; for (const [p, c] of b) { for (let i = 0; i < 3; i++) s[i] += p[i] * c; w += c; } return s.map((v) => Math.round(v / w)) as RGB; };
  let pal = boxes.map(mean);
  for (let pass = 0; pass < 6; pass++) { const g: [RGB, number][][] = pal.map(() => []); for (const e of h) g[nearest(pal, e[0])].push(e); pal = g.map((b, i) => (b.length ? mean(b) : pal[i])); }
  return pal;
}
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** Ramène chaque pixel à la couleur la plus proche de la palette ; le tramage alterne deux voisines. */
export function toPalette(b: Buf, r: Rect, pal: RGB[], dither: number, sel?: Sel): Buf {
  const o = cloneBuf(b);
  if (!pal.length) return o;
  each(b, r, sel, (i, x, y) => {
    if (!b.data[i + 3]) return;
    const t = dither ? ((BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16 - 0.5) * 96 * dither : 0, c = pal[nearest(pal, [b.data[i] + t, b.data[i + 1] + t, b.data[i + 2] + t])];
    o.data.set(c, i);
  });
  return o;
}
/** Remplace une couleur et ses voisines. `shade` garde les écarts de relief autour de la couleur visée. */
export function replaceColor(b: Buf, r: Rect, from: RGB, to: RGB, tol: number, shade: boolean, sel?: Sel): Buf {
  const o = cloneBuf(b);
  each(b, r, sel, (i) => {
    if (!b.data[i + 3] || dist(b.data, from, i) > tol * MAX_DIST) return;
    for (let c = 0; c < 3; c++) o.data[i + c] = shade ? to[c] + (b.data[i + c] - from[c]) : to[c];
  });
  return o;
}
/** Contour d'un pixel : autour de la silhouette, ou sur ses pixels de bord. `auto` assombrit la couleur voisine. */
export function outline(b: Buf, r: Rect, color: RGB, where: 'out' | 'in', corners: boolean, auto: boolean, sel?: Sel): Buf {
  const o = cloneBuf(b), solid = (x: number, y: number) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h && b.data[(y * b.w + x) * 4 + 3] > 127;
  const near = corners ? [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]] : [[1, 0], [-1, 0], [0, 1], [0, -1]];
  each(b, r, sel, (i, x, y) => {
    const s = solid(x, y);
    if (where === 'out' ? s : !s) return;
    const n = near.find(([dx, dy]) => solid(x + dx, y + dy) !== s);
    if (!n) return;
    const j = where === 'out' ? ((y + n[1]) * b.w + x + n[0]) * 4 : i;
    o.data.set(auto ? [b.data[j] * 0.45, b.data[j + 1] * 0.45, b.data[j + 2] * 0.5, 255] : [...color, 255], i);
  });
  return o;
}
/** Rupture aux bords opposés, rapportée au contraste habituel entre pixels voisins. Au-delà de 1,5, le raccord se voit. */
export function seamScore(b: Buf, r: Rect): { h: number; v: number } {
  const at = (x: number, y: number) => ((r.y + y) * b.w + r.x + x) * 4, d = (i: number, j: number) => dist(b.data, b.data, i, j) + Math.abs(b.data[i + 3] - b.data[j + 3]);
  let ih = 0, iv = 0, sh = 0, sv = 0;
  for (let y = 0; y < r.h; y++) { for (let x = 0; x + 1 < r.w; x++) ih += d(at(x, y), at(x + 1, y)); sh += d(at(r.w - 1, y), at(0, y)); }
  for (let x = 0; x < r.w; x++) { for (let y = 0; y + 1 < r.h; y++) iv += d(at(x, y), at(x, y + 1)); sv += d(at(x, r.h - 1), at(x, 0)); }
  const ratio = (s: number, n: number, i: number, m: number) => s / n / Math.max(4, i / Math.max(1, m));
  return { h: ratio(sh, r.h, ih, (r.w - 1) * r.h), v: ratio(sv, r.w, iv, (r.h - 1) * r.w) };
}
/** Fond les bords opposés l'un vers l'autre sur `band` pixels, pour que la texture se répète sans couture. */
export function seamless(b: Buf, r: Rect, band: number, axis: 'h' | 'v' | 'both', sel?: Sel): Buf {
  let src = b;
  for (const ax of axis === 'both' ? (['h', 'v'] as const) : [axis]) {
    const o = cloneBuf(src), n = ax === 'h' ? r.w : r.h, k = Math.min(Math.max(1, band), n >> 1);
    each(src, r, sel, (i, x, y) => {
      const p = ax === 'h' ? x - r.x : y - r.y, e = Math.min(p, n - 1 - p);
      if (e >= k) return;
      const q = n - 1 - p, j = (ax === 'h' ? y * b.w + r.x + q : (r.y + q) * b.w + x) * 4, t = 0.5 * (1 - e / k), a = src.data[i + 3], c = src.data[j + 3], al = a * (1 - t) + c * t;
      for (let m = 0; m < 3; m++) o.data[i + m] = al ? (src.data[i + m] * a * (1 - t) + src.data[j + m] * c * t) / al : 0;
      o.data[i + 3] = al;
    });
    src = o;
  }
  return src === b ? cloneBuf(b) : src;
}
export const PATTERNS = { checker: 'Damier', bricks: 'Briques', stripes: 'Rayures', diagonal: 'Diagonales', dots: 'Points', grid: 'Quadrillage', noise: 'Grain' } as const;
export type Pattern = keyof typeof PATTERNS;
const rnd = (x: number, y: number, s: number) => { let h = Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263) ^ Math.imul(s + 1, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** Motif répété à deux couleurs, raccordé aux bords quand le pas divise la taille. `alt` nul : fond transparent. */
export function pattern(w: number, h: number, r: Rect, kind: Pattern, step: number, c0: RGB, c1: RGB | null, seed = 0): Buf {
  const o = newBuf(w, h), s = Math.max(1, Math.round(step));
  const on = (x: number, y: number): boolean => {
    const X = Math.floor(x / s), Y = Math.floor(y / s);
    switch (kind) {
      case 'checker': return (X + Y) % 2 === 0;
      case 'stripes': return Y % 2 === 0;
      case 'diagonal': return (x + y) % (2 * s) < s;
      case 'grid': return x % s === 0 || y % s === 0;
      case 'bricks': return y % s === s - 1 || (x + (Y % 2) * s) % (2 * s) === 2 * s - 1;
      case 'dots': { const c = (s - 1) / 2; return (X + Y) % 2 === 0 && Math.hypot((x % s) - c, (y % s) - c) <= s / 3 + 0.1; }
      case 'noise': return rnd(X, Y, seed) < 0.5;
    }
  };
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) { const c = on(x, y) ? c0 : c1; if (c) o.data.set([...c, 255], ((r.y + y) * w + r.x + x) * 4); }
  return o;
}
/** Variation naturelle : chaque pixel s'éclaircit ou s'assombrit un peu, toujours de la même façon pour une graine donnée. */
export function jitter(b: Buf, r: Rect, amount: number, seed: number, sel?: Sel): Buf {
  const o = cloneBuf(b);
  each(b, r, sel, (i, x, y) => { const k = 1 + (rnd(x - r.x, y - r.y, seed) * 2 - 1) * amount; for (let c = 0; c < 3; c++) o.data[i + c] = b.data[i + c] * k; });
  return o;
}
/** Différence entre deux images de même taille : pixels changés et masque. */
export function diff(a: Buf, b: Buf): { n: number; mask: Uint8Array } | null {
  if (a.w !== b.w || a.h !== b.h) return null;
  const mask = new Uint8Array(a.w * a.h);
  let n = 0;
  for (let k = 0; k < mask.length; k++) { const i = k * 4; if (a.data[i + 3] !== b.data[i + 3] || (a.data[i + 3] && (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2]))) { mask[k] = 255; n++; } }
  return { n, mask };
}

const pal = (s: string) => s.split(' ').map((c) => `#${c}`);
/** Palettes de départ. Les teintures reprennent les valeurs publiques des 16 couleurs du jeu ; les autres sont originales. */
export const PALETTES: [string, string[]][] = [
  ['Teintures', pal('f9fffe 9d9d97 474f52 1d1d21 835432 b02e26 f9801d fed83d 80c71f 5e7c16 169c9c 3ab3da 3c44aa 8932b8 c74ebd f38baa')],
  ['Pierre', pal('2b2d31 42454b 5a5e65 74797f 8f9499 acb0b3 c9cccd e4e5e3')],
  ['Bois', pal('2e1d12 4a3020 6b4629 8c5f36 a97a48 c59a63 dcba86 efd9b0')],
  ['Nature', pal('1f3318 2f4d1f 457029 5e9135 82b347 a9cf66 5c4028 8a6a42')],
  ['Nether', pal('1c0b10 3a1118 5e1a1f 8a2a25 b94a2c e07b35 f5b44c 2f7f7a')],
  ['Océan', pal('0b1d33 123457 1a5279 23769b 35a0b8 62c6cb a5e3dc eaf8f0')],
];
