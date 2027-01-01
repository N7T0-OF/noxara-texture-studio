import { add, cross, dot, len, mul, norm, sub, type Model, type Quad, type V3 } from './model';
import { coverage, dabRadius, dabStep, dabStrength, type Brush } from './brush';
import type { Stroke } from './stroke';

/** Dimensions d'une texture telles que vues par le modèle : image d'animation courante comprise. */
export interface TexInfo { w: number; h: number; /** décalage vertical de l'image courante, en texels */ oy: number; alpha?: (x: number, y: number) => number }
export type TexLookup = (path: string) => TexInfo | null;
export interface Hit { quad: Quad; p: V3; t: number; /** coordonnées continues en texels dans la texture entière */ x: number; y: number }

/** Coordonnées (s, t) d'un point du plan dans le quad, chacune entre 0 et 1 à l'intérieur. */
export function quadParams(q: Quad, p: V3): [number, number] {
  const d = sub(p, q.o);
  return [dot(d, q.eu) / dot(q.eu, q.eu), dot(d, q.ev) / dot(q.ev, q.ev)];
}
export const toTexel = (q: Quad, s: number, t: number, i: TexInfo): [number, number] => [(q.uv[0] + (q.uv[2] - q.uv[0]) * s) * i.w, (q.uv[1] + (q.uv[3] - q.uv[1]) * t) * i.h + i.oy];
export function texelToWorld(q: Quad, x: number, y: number, i: TexInfo): V3 {
  const s = (x / i.w - q.uv[0]) / (q.uv[2] - q.uv[0]), t = ((y - i.oy) / i.h - q.uv[1]) / (q.uv[3] - q.uv[1]);
  return add(q.o, add(mul(q.eu, s), mul(q.ev, t)));
}
const clampTexel = (v: number, a: number, b: number) => Math.min(Math.max(v, Math.min(a, b) + 1e-4), Math.max(a, b) - 1e-4);

const sameSpot = (a: Quad, b: Quad) => dot(a.n, b.n) > 0.999 && len(sub(add(a.o, mul(add(a.eu, a.ev), 0.5)), add(b.o, mul(add(b.eu, b.ev), 0.5)))) < 1e-3;

/**
 * Lancer de rayon sur le modèle. `prefer` départage les faces superposées (côté de l'herbe et
 * son overlay) : on peint la texture active, sinon la première déclarée.
 */
export function pick(m: Model, orig: V3, dir: V3, tex: TexLookup, prefer?: string): Hit | null {
  let best: Hit | null = null;
  for (const q of m.quads) {
    const nd = dot(q.n, dir);
    if (nd > -1e-9 && !q.double) continue;
    if (Math.abs(nd) < 1e-9) continue;
    const t = dot(sub(q.o, orig), q.n) / nd;
    if (t <= 0 || (best && t > best.t + 1e-4)) continue;
    const p = add(orig, mul(dir, t));
    const [s, v] = quadParams(q, p);
    if (s < 0 || v < 0 || s > 1 || v > 1) continue;
    const i = tex(q.tex);
    if (!i) continue;
    let [x, y] = toTexel(q, s, v, i);
    x = clampTexel(x, q.uv[0] * i.w, q.uv[2] * i.w);
    y = clampTexel(y, q.uv[1] * i.h + i.oy, q.uv[3] * i.h + i.oy);
    if (q.overlay && i.alpha && !i.alpha(Math.floor(x), Math.floor(y))) continue;
    if (best && Math.abs(t - best.t) <= 1e-4 && !(q.tex === prefer && best.quad.tex !== prefer)) continue;
    best = { quad: q, p, t, x, y };
  }
  return best;
}

/** Texel d'un quad sous un point de son plan. */
const onQuad = (q: Quad, p: V3, i: TexInfo): [number, number] | null => { const [s, t] = quadParams(q, p); if (s < 0 || t < 0 || s > 1 || t > 1) return null; const [x, y] = toTexel(q, s, t, i); return [Math.floor(x), Math.floor(y)]; };
/** Repère d'une empreinte : position, axes de la texture et normale, en espace modèle. */
export interface Frame { P: V3; U: V3; V: V3; N: V3; texel: number; overlay: boolean }
export function hitFrame(h: Hit, i: TexInfo, b: Brush, pressure: number): Frame {
  const q = h.quad, du = Math.abs(q.uv[2] - q.uv[0]) * i.w, dv = Math.abs(q.uv[3] - q.uv[1]) * i.h;
  const texel = (len(q.eu) / du + len(q.ev) / dv) / 2;
  let { x, y } = h;
  if (b.kind === 'pixel') {
    const odd = Math.round(dabRadius(b, pressure) * 2) % 2;
    x = odd ? Math.floor(x) + 0.5 : Math.round(x);
    y = odd ? Math.floor(y) + 0.5 : Math.round(y);
  }
  const s = Math.sign(q.uv[2] - q.uv[0]) || 1, t = Math.sign(q.uv[3] - q.uv[1]) || 1;
  return { P: texelToWorld(q, x, y, i), U: mul(norm(q.eu), s), V: mul(norm(q.ev), t), N: q.n, texel, overlay: !!q.overlay };
}
export const mirrorFrame = (f: Frame, axis: 0 | 2, c = 8): Frame => {
  const m = (v: V3): V3 => v.map((k, i) => (i === axis ? -k : k)) as V3;
  const P = [...f.P] as V3;
  P[axis] = 2 * c - P[axis];
  return { P, U: m(f.U), V: m(f.V), N: m(f.N), texel: f.texel, overlay: f.overlay };
};

/**
 * Pose une empreinte sur la surface. Chaque texel proche est ramené en 3D, puis « déplié » dans
 * le plan de la face touchée : un trait franchit donc les arêtes sans couture, même lorsque la
 * face voisine utilise une autre texture, une autre résolution ou des UV tournées.
 */
export function dab3D(stroke: Stroke, m: Model, f: Frame, tex: TexLookup, pressure: number, prefer?: string) {
  const b = stroke.brush, r = dabRadius(b, pressure), strength = dabStrength(b, pressure), R = (r + 1) * f.texel;
  const near: Quad[] = [], over = new Map<Quad, Quad[]>();
  for (const q of m.quads) {
    // Une couche externe d'entité et le corps qu'elle recouvre se peignent séparément.
    if (!!q.overlay !== f.overlay || Math.abs(dot(sub(f.P, q.o), q.n)) > R) continue;
    const facing = dot(q.n, f.N);
    if (facing < -0.2 && !q.double) continue;
    const twin = near.findIndex((k) => sameSpot(k, q));
    // Faces superposées (côté de l'herbe et sa frange) : la texture choisie, sinon ce que l'on voit en chaque point.
    if (twin >= 0) { const k = near[twin]; if (q.tex === prefer && k.tex !== prefer) near[twin] = q; else if (q.tex !== k.tex) over.set(k, [...(over.get(k) ?? []), q]); continue; }
    near.push(q);
  }
  for (const q of near) {
    const i = tex(q.tex);
    if (!i) continue;
    const [s, t] = quadParams(q, f.P), rs = R / len(q.eu), rt = R / len(q.ev);
    if (s + rs < 0 || s - rs > 1 || t + rt < 0 || t - rt > 1) continue;
    const c = (v: number) => Math.min(1, Math.max(0, v));
    const [ax, ay] = toTexel(q, c(s - rs), c(t - rt), i), [bx, by] = toTexel(q, c(s + rs), c(t + rt), i);
    const x0 = Math.floor(Math.min(ax, bx) + 1e-6), x1 = Math.ceil(Math.max(ax, bx) - 1e-6), y0 = Math.floor(Math.min(ay, by) + 1e-6), y1 = Math.ceil(Math.max(ay, by) - 1e-6);
    const nu = dot(q.n, f.U), nv = dot(q.n, f.V), rest = Math.max(0, 1 - Math.abs(nu) - Math.abs(nv));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const d = sub(texelToWorld(q, x + 0.5, y + 0.5, i), f.P);
      const n = dot(d, f.N), k = Math.abs(n) * (n < 0 ? 1 : -1);
      if (Math.abs(n) * rest > f.texel * Math.max(0.6, r * 0.5)) continue;
      const u = (dot(d, f.U) + k * nu) / f.texel, v = (dot(d, f.V) + k * nv) / f.texel;
      const cov = coverage(b, u, v, r, x, y);
      if (cov <= 0) continue;
      const top = over.get(q)?.findLast((o) => { const j = tex(o.tex), c = j && onQuad(o, texelToWorld(q, x + 0.5, y + 0.5, i), j); return !!c && !!j!.alpha && stroke.opaqueAtStart(o.tex, c[0], c[1], () => j!.alpha!(c[0], c[1]) > 0); });
      if (top) { const c = onQuad(top, texelToWorld(q, x + 0.5, y + 0.5, i), tex(top.tex)!)!; stroke.plot(top.tex, c[0], c[1], cov * strength); } else stroke.plot(q.tex, x, y, cov * strength);
    }
  }
}

/** Interpole un trait à l'écran et relance un rayon à chaque pas : il suit la surface sans trou. */
export function walk3D(
  stroke: Stroke, m: Model, a: { x: number; y: number; p: number }, b: { x: number; y: number; p: number },
  ray: (x: number, y: number) => { o: V3; d: V3 }, pxPerUnit: number, tex: TexLookup, prefer: string | undefined, mirrors: (0 | 2)[], includeStart: boolean,
): Hit | null {
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  let last: Hit | null = null, d = includeStart ? 0 : 1e-6;
  const at = (k: number) => {
    const t = dist ? k / dist : 0, p = a.p + (b.p - a.p) * t, r = ray(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
    const h = pick(m, r.o, r.d, tex, prefer);
    const br = stroke.brush;
    if (!h) return Math.max(1, dabStep(br, dabRadius(br, p)) * pxPerUnit * 0.5);
    last = h;
    const i = tex(h.quad.tex)!, f = hitFrame(h, i, br, p);
    if (br.scatter) for (const ax of [f.U, f.V]) f.P = add(f.P, mul(ax, Math.round((Math.random() * 2 - 1) * br.scatter) * f.texel));
    [f, ...mirrors.map((ax) => mirrorFrame(f, ax))].forEach((F, slot) => { dab3D(stroke, m, F, tex, p, prefer); stroke.endDab(slot); });
    return Math.max(0.5, dabStep(br, dabRadius(br, p)) * f.texel * pxPerUnit);
  };
  while (d < dist) d += at(d);
  at(dist);
  return last;
}
export const quadNormal = (q: Quad) => norm(cross(q.ev, q.eu));
