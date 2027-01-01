import { clipRect, fullRect, readRect, unionRect, type Buf, type Rect, type RGBA } from './pixels';
import { coverage, dabRadius, dabStep, dabStrength, snapCenter, type Brush } from './brush';

/** Destination d'un trait : un tampon de calque (ou de masque) d'une texture. */
export interface StrokeTarget { path: string; buf: Buf; alphaLock: boolean; isMask: boolean; clip?: Rect; sel?: Uint8Array | null; /** teinte appliquée par le jeu (0-1) : la couleur posée est divisée d'autant */ tint?: RGB | null }
export type RGB = [number, number, number];
interface Live extends StrokeTarget { before: Uint8ClampedArray; mask: Float32Array; pending: Rect | null; total: Rect | null; clipR: Rect }
export interface PixelPatch { path: string; buf: Buf; rect: Rect; before: Uint8ClampedArray; after: Uint8ClampedArray }

/**
 * Un trait, éventuellement à cheval sur plusieurs textures (peinture 3D).
 * La couverture est cumulée dans un masque puis appliquée à la copie « avant » :
 * repasser au même endroit dans un même trait n'assombrit donc pas la couleur.
 */
export class Stroke {
  private live = new Map<string, Live | null>();
  constructor(
    readonly brush: Brush,
    private color: RGBA,
    private erase: boolean,
    private resolve: (path: string) => StrokeTarget | null,
    /** Estompe : chaque empreinte étale la couleur ramassée au lieu d'en poser une. */
    private smudge = false,
  ) {}
  private seen = new Map<string, boolean>();
  /** Opacité d'un texel avant le trait : gommer une couche ne doit pas entamer celle du dessous. */
  opaqueAtStart(path: string, x: number, y: number, now: () => boolean) { const k = `${path}|${x}|${y}`; let v = this.seen.get(k); if (v === undefined) this.seen.set(k, (v = now())); return v; }
  private batch: { t: Live; k: number; c: number }[] = [];
  private carried = new Map<number, [number, number, number, number]>();

  private target(path: string): Live | null {
    let t = this.live.get(path);
    if (t === undefined) {
      const r = this.resolve(path);
      t = r && { ...r, before: r.buf.data.slice(), mask: new Float32Array(r.buf.w * r.buf.h), pending: null, total: null, clipR: clipRect(r.clip ?? fullRect(r.buf), fullRect(r.buf)) };
      this.live.set(path, t);
    }
    return t;
  }
  plot(path: string, x: number, y: number, cov: number) {
    const t = this.target(path);
    if (!t || cov <= 0) return;
    const c = t.clipR;
    if (x < c.x || y < c.y || x >= c.x + c.w || y >= c.y + c.h) return;
    const k = y * t.buf.w + x;
    if (t.sel) { cov *= t.sel[k] / 255; if (!cov) return; }
    if (this.smudge) { this.batch.push({ t, k, c: cov }); this.extend(t, x, y); return; }
    const m = this.brush.buildUp ? t.mask[k] + cov * (1 - t.mask[k]) : Math.max(t.mask[k], cov);
    if (m === t.mask[k]) return;
    t.mask[k] = m;
    this.extend(t, x, y);
  }
  private extend(t: Live, x: number, y: number) {
    const p = t.pending;
    if (!p) t.pending = { x, y, w: 1, h: 1 };
    else if (x < p.x || y < p.y || x >= p.x + p.w || y >= p.y + p.h) t.pending = unionRect(p, { x, y, w: 1, h: 1 });
  }
  /**
   * Fin d'une empreinte. En estompe, elle dépose la couleur portée puis en ramasse une nouvelle.
   * `slot` sépare les traits symétriques, qui portent chacun leur couleur. Calcul en alpha prémultiplié.
   */
  endDab(slot = 0) {
    const l = this.batch;
    if (!this.smudge || !l.length) return;
    this.batch = [];
    const s = [0, 0, 0, 0];
    let n = 0;
    for (const { t, k, c } of l) { const d = t.buf.data, i = k * 4, a = d[i + 3] * c; s[0] += d[i] * a; s[1] += d[i + 1] * a; s[2] += d[i + 2] * a; s[3] += a; n += c; }
    const seen: [number, number, number, number] = [s[0] / n, s[1] / n, s[2] / n, s[3] / n], old = this.carried.get(slot);
    if (!old) { this.carried.set(slot, seen); return; }
    for (const { t, k, c } of l) {
      const d = t.buf.data, i = k * 4, a = c * this.brush.opacity, a0 = d[i + 3], a1 = a0 + (old[3] - a0) * a;
      if (t.alphaLock && !a0) continue;
      if (a1 > 0) for (let j = 0; j < 3; j++) d[i + j] = (d[i + j] * a0 * (1 - a) + old[j] * a) / a1;
      if (!t.alphaLock) d[i + 3] = a1;
    }
    this.carried.set(slot, old.map((v, j) => v + (seen[j] - v) * 0.35) as typeof seen);
  }
  /** Empreinte 2D centrée en (cx, cy), en texels. `mirror` liste les axes de symétrie. */
  dab2D(path: string, cx: number, cy: number, pressure: number, mirror: ((x: number, y: number) => [number, number])[] = []) {
    const b = this.brush, r = dabRadius(b, pressure), s = dabStrength(b, pressure);
    let slot = 0;
    for (const m of [(x: number, y: number): [number, number] => [x, y], ...mirror]) {
      let [x, y] = m(cx, cy);
      x = snapCenter(b, x, r); y = snapCenter(b, y, r);
      const R = Math.ceil(r + 1);
      for (let ty = Math.floor(y - R); ty <= y + R; ty++) for (let tx = Math.floor(x - R); tx <= x + R; tx++) {
        const c = coverage(b, tx + 0.5 - x, ty + 0.5 - y, r, tx, ty);
        if (c > 0) this.plot(path, tx, ty, c * s);
      }
      this.endDab(slot++);
    }
  }
  /** Applique la couverture en attente et renvoie les zones modifiées. */
  flush(): { path: string; rect: Rect }[] {
    const out: { path: string; rect: Rect }[] = [];
    for (const t of this.live.values()) {
      if (!t?.pending) continue;
      const r = t.pending, d = t.buf.data, B = t.before, w = t.buf.w;
      let [cr, cg, cb] = this.color;
      const ca = (this.color[3] / 255) * this.brush.opacity;
      if (t.tint && !t.isMask) { cr = Math.min(255, cr / t.tint[0]); cg = Math.min(255, cg / t.tint[1]); cb = Math.min(255, cb / t.tint[2]); }
      if (t.isMask) cr = cg = cb = this.erase ? 0 : Math.round(0.3 * cr + 0.59 * cg + 0.11 * cb);
      if (!this.smudge) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
        const k = y * w + x, i = k * 4, a = t.mask[k] * ca;
        if (!a) continue;
        const ab = B[i + 3] / 255;
        if (this.erase && !t.isMask) {
          if (!t.alphaLock) d[i + 3] = B[i + 3] * (1 - a);
          continue;
        }
        const ao = t.alphaLock ? ab : a + ab * (1 - a);
        const q = t.alphaLock ? a : a / ao;
        if (t.alphaLock && !ab) continue;
        d[i] = cr * q + B[i] * (1 - q);
        d[i + 1] = cg * q + B[i + 1] * (1 - q);
        d[i + 2] = cb * q + B[i + 2] * (1 - q);
        d[i + 3] = ao * 255;
      }
      t.buf.rev++;
      t.total = unionRect(t.total, r);
      t.pending = null;
      out.push({ path: t.path, rect: r });
    }
    return out;
  }
  finish(): PixelPatch[] {
    this.flush();
    const out: PixelPatch[] = [];
    for (const t of this.live.values()) if (t?.total) {
      const rect = t.total;
      out.push({ path: t.path, buf: t.buf, rect, before: readRect({ ...t.buf, data: t.before }, rect), after: readRect(t.buf, rect) });
    }
    return out;
  }
  cancel(): string[] {
    const out: string[] = [];
    for (const t of this.live.values()) if (t) { t.buf.data.set(t.before); t.buf.rev++; out.push(t.path); }
    return out;
  }
}

/** Parcourt un segment 2D en posant des empreintes régulièrement espacées ; `rest` est la distance déjà parcourue. */
export function walk2D(b: Brush, x0: number, y0: number, x1: number, y1: number, p0: number, p1: number, rest: number, dab: (x: number, y: number, p: number) => void): number {
  const len = Math.hypot(x1 - x0, y1 - y0);
  let d = dabStep(b, dabRadius(b, p0)) - rest;
  if (len === 0) return rest;
  let last = -rest;
  while (d <= len) {
    const t = d / len, p = p0 + (p1 - p0) * t;
    let x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
    if (b.scatter) { x += (Math.random() * 2 - 1) * b.scatter; y += (Math.random() * 2 - 1) * b.scatter; }
    dab(x, y, p);
    last = d;
    d += dabStep(b, dabRadius(b, p));
  }
  return len - last;
}
