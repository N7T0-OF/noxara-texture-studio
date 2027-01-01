import { toTexel, type TexLookup } from './surface';
import type { Quad } from './model';
import { newBuf, type Buf } from './pixels';

/** Extrait une face telle qu'on la voit, redressée, à la résolution de sa texture. */
export function grabFace(q: Quad, src: Buf, info: NonNullable<ReturnType<TexLookup>>): Buf {
  const du = Math.abs(q.uv[2] - q.uv[0]) * info.w, dv = Math.abs(q.uv[3] - q.uv[1]) * info.h, w = Math.max(1, Math.round(du)), h = Math.max(1, Math.round(dv)), o = newBuf(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [u, v] = toTexel(q, (x + 0.5) / w, (y + 0.5) / h, info), k = (Math.min(src.h - 1, Math.floor(v)) * src.w + Math.min(src.w - 1, Math.floor(u))) * 4;
    o.data.set(src.data.subarray(k, k + 4), (y * w + x) * 4);
  }
  return o;
}
/** Pose une image redressée sur une face, en suivant ses UV, même retournées ou d'une autre taille. */
export function putFace(q: Quad, img: Buf, dst: Buf, info: NonNullable<ReturnType<TexLookup>>) {
  const x0 = Math.min(q.uv[0], q.uv[2]) * info.w, x1 = Math.max(q.uv[0], q.uv[2]) * info.w, y0 = Math.min(q.uv[1], q.uv[3]) * info.h, y1 = Math.max(q.uv[1], q.uv[3]) * info.h, oy = info.oy ?? 0;
  for (let y = Math.floor(y0 + 1e-6); y < Math.ceil(y1 - 1e-6); y++) for (let x = Math.floor(x0 + 1e-6); x < Math.ceil(x1 - 1e-6); x++) {
    const s = ((x + 0.5) / info.w - q.uv[0]) / (q.uv[2] - q.uv[0] || 1), t = ((y + 0.5) / info.h - q.uv[1]) / (q.uv[3] - q.uv[1] || 1);
    const k = (Math.min(img.h - 1, Math.max(0, Math.floor(t * img.h))) * img.w + Math.min(img.w - 1, Math.max(0, Math.floor(s * img.w)))) * 4;
    dst.data.set(img.data.subarray(k, k + 4), ((y + oy) * dst.w + x) * 4);
  }
  dst.rev++;
}
