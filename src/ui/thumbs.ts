import { frameSize } from '../core/animation';
import { hexToRgb, type Buf } from '../core/pixels';
import { tintFor, type Resource } from '../core/library';
import { dot, norm, cross, type Quad, type V3 } from '../core/model';
import { engine } from '../state/engine';

const canvases = new WeakMap<Buf, { rev: number; c: HTMLCanvasElement }>();
/** Canvas à la taille de la texture, refait seulement si ses pixels ont changé. */
export function bufCanvas(b: Buf): HTMLCanvasElement {
  let e = canvases.get(b);
  if (!e) { const c = document.createElement('canvas'); c.width = b.w; c.height = b.h; e = { rev: -1, c }; canvases.set(b, e); }
  if (e.rev !== b.rev) { e.c.getContext('2d')!.putImageData(new ImageData(b.data as Uint8ClampedArray<ArrayBuffer>, b.w, b.h), 0, 0); e.rev = b.rev; }
  return e.c;
}
const tinted = new WeakMap<Buf, { rev: string; c: HTMLCanvasElement }>();
/** Même image, colorée comme le jeu la colore : la 2D et la 3D montrent les mêmes couleurs. */
export function tintedCanvas(b: Buf, t: [number, number, number]): HTMLCanvasElement {
  const rev = `${b.rev}|${t.join()}`, o = tinted.get(b);
  if (o?.rev === rev) return o.c;
  const c = o?.c ?? document.createElement('canvas'), d = new Uint8ClampedArray(b.data.length), s = b.data;
  c.width = b.w; c.height = b.h;
  for (let i = 0; i < d.length; i += 4) { d[i] = s[i] * t[0]; d[i + 1] = s[i + 1] * t[1]; d[i + 2] = s[i + 2] * t[2]; d[i + 3] = s[i + 3]; }
  c.getContext('2d')!.putImageData(new ImageData(d, b.w, b.h), 0, 0);
  tinted.set(b, { rev, c });
  return c;
}
/** Texture plate centrée dans le canvas, première image seulement. */
export function drawFlat(c: HTMLCanvasElement, b: Buf, path?: string) {
  const x = c.getContext('2d')!, f = frameSize(b.w, b.h, path ? engine.anim(path) : null);
  const fh = Math.min(f.fh, b.h), k = Math.min(c.width / f.fw, c.height / fh), w = f.fw * k, h = fh * k;
  x.clearRect(0, 0, c.width, c.height);
  x.imageSmoothingEnabled = f.fw > c.width * 1.5;
  x.drawImage(bufCanvas(b), 0, 0, f.fw, fh, (c.width - w) / 2, (c.height - h) / 2, w, h);
}
const VIEW: V3 = norm([1, 0.816, -1]), RIGHT: V3 = norm(cross([0, 1, 0], VIEW)), UP: V3 = cross(VIEW, RIGHT);

/** Vignette isométrique d'un bloc ou d'une entité, dessinée en 2D : pas de contexte WebGL par ligne. */
export async function drawThumb(c: HTMLCanvasElement, r: Resource) {
  const paths = r.textures.slice(0, r.kind === 'texture' ? 1 : 12), bufs = new Map<string, Buf>();
  await Promise.all(paths.map(async (p) => { const b = await engine.preview(p); if (b) bufs.set(p, b); }));
  const first = bufs.get(paths[0]);
  if (!first) return;
  const m = engine.quadsFor(r, (p) => bufs.get(p) ?? engine.size(p), () => null);
  const qs = m.quads.filter((q) => bufs.has(q.tex) && (dot(q.n, VIEW) > 0.01 || q.double));
  if (m.kind === 'flat' || m.kind === 'item' || !qs.length) { drawFlat(c, first, paths[0]); return; }
  const pr = (p: V3): [number, number] => [dot(p, RIGHT), -dot(p, UP)];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const q of qs) for (const [s, t] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    const [x, y] = pr([0, 1, 2].map((i) => q.o[i] + q.eu[i] * s + q.ev[i] * t) as V3);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const k = Math.min(c.width / (x1 - x0), c.height / (y1 - y0)) * 0.96, ox = c.width / 2 - ((x0 + x1) / 2) * k, oy = c.height / 2 - ((y0 + y1) / 2) * k;
  const depth = (q: Quad) => dot(q.o, VIEW) + (dot(q.eu, VIEW) + dot(q.ev, VIEW)) / 2;
  const x = c.getContext('2d')!;
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.clearRect(0, 0, c.width, c.height);
  const tint = tintFor(r.id);
  for (const q of qs.map((q, i) => ({ q, i, d: depth(q) })).sort((a, b) => a.d - b.d || a.i - b.i).map((e) => e.q)) {
    const b = bufs.get(q.tex)!, f = frameSize(b.w, b.h, engine.anim(q.tex));
    const u = q.uv[0] * f.fw, v = q.uv[1] * f.fh, du = (q.uv[2] - q.uv[0]) * f.fw, dv = (q.uv[3] - q.uv[1]) * f.fh;
    const sw = Math.max(1, Math.round(Math.abs(du))), sh = Math.max(1, Math.round(Math.abs(dv)));
    const t = document.createElement('canvas');
    t.width = sw; t.height = sh;
    const g = t.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    g.setTransform(Math.sign(du) || 1, 0, 0, Math.sign(dv) || 1, du < 0 ? sw : 0, dv < 0 ? sh : 0);
    g.drawImage(bufCanvas(b), Math.round(Math.min(u, u + du)), Math.round(Math.min(v, v + dv)), sw, sh, 0, 0, sw, sh);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-atop';
    if (q.tint >= 0 && tint) {
      const [R, G, B] = hexToRgb(tint), d = g.getImageData(0, 0, sw, sh);
      for (let i = 0; i < d.data.length; i += 4) { d.data[i] *= R / 255; d.data[i + 1] *= G / 255; d.data[i + 2] *= B / 255; }
      g.putImageData(d, 0, 0);
    }
    if (q.shade < 1) { g.fillStyle = `rgba(0,0,0,${1 - q.shade})`; g.fillRect(0, 0, sw, sh); }
    const [px, py] = pr(q.o), [ax, ay] = pr(q.eu), [bx, by] = pr(q.ev);
    x.setTransform((ax * k) / sw, (ay * k) / sw, (bx * k) / sh, (by * k) / sh, ox + px * k, oy + py * k);
    x.imageSmoothingEnabled = sw > c.width;
    x.drawImage(t, 0, 0);
  }
  x.setTransform(1, 0, 0, 1, 0, 0);
}
