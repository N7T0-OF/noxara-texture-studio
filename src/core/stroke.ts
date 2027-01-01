import { clipRect, fullRect, readRect, unionRect, type Buf, type Rect, type RGBA } from './pixels';
import { coverage, dabRadius, dabStep, dabStrength, snapCenter, type Brush } from './brush';

/** Destination d'un trait : un tampon de calque (ou de masque) d'une texture. */
export interface StrokeTarget { path: string; buf: Buf; alphaLock: boolean; isMask: boolean; clip?: Rect; sel?: Uint8Array | null }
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
  ) {}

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
    const m = this.brush.buildUp ? t.mask[k] + cov * (1 - t.mask[k]) : Math.max(t.mask[k], cov);
    if (m === t.mask[k]) return;
    t.mask[k] = m;
    const p = t.pending;
    if (!p) t.pending = { x, y, w: 1, h: 1 };
    else if (x < p.x || y < p.y || x >= p.x + p.w || y >= p.y + p.h) t.pending = unionRect(p, { x, y, w: 1, h: 1 });
  }
  /** Empreinte 2D centrée en (cx, cy), en texels. `mirror` liste les axes de symétrie. */
  dab2D(path: string, cx: number, cy: number, pressure: number, mirror: ((x: number, y: number) => [number, number])[] = []) {
    const b = this.brush, r = dabRadius(b, pressure), s = dabStrength(b, pressure);
    for (const m of [(x: number, y: number): [number, number] => [x, y], ...mirror]) {
      let [x, y] = m(cx, cy);
      x = snapCenter(b, x, r); y = snapCenter(b, y, r);
      const R = Math.ceil(r + 1);
      for (let ty = Math.floor(y - R); ty <= y + R; ty++) for (let tx = Math.floor(x - R); tx <= x + R; tx++) {
        const c = coverage(b, tx + 0.5 - x, ty + 0.5 - y, r, tx, ty);
        if (c > 0) this.plot(path, tx, ty, c * s);
      }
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
      if (t.isMask) cr = cg = cb = this.erase ? 0 : Math.round(0.3 * cr + 0.59 * cg + 0.11 * cb);
      for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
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
