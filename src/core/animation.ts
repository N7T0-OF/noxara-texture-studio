import { newBuf, readRect, writeRect, type Buf } from './pixels';

export interface AnimMeta {
  frametime: number;
  interpolate: boolean;
  /** Ordre de lecture ; vide = ordre naturel. */
  frames: { index: number; time?: number }[];
  /** Taille d'une image si précisée dans le .mcmeta. */
  width?: number;
  height?: number;
}
export function parseAnim(json: string | null | undefined): AnimMeta | null {
  if (!json) return null;
  try {
    const a = JSON.parse(json).animation;
    if (!a) return null;
    return {
      frametime: Math.max(1, a.frametime ?? 1), interpolate: !!a.interpolate, width: a.width, height: a.height,
      frames: (a.frames ?? []).map((f: number | { index: number; time?: number }) => (typeof f === 'number' ? { index: f } : { index: f.index, time: f.time })),
    };
  } catch { return null; }
}
/** Réinjecte l'animation dans le .mcmeta d'origine sans toucher aux autres sections. */
export function writeAnim(original: string | null, a: AnimMeta | null): string | null {
  let root: Record<string, unknown> = {};
  try { root = original ? JSON.parse(original) : {}; } catch { /* mcmeta illisible : on repart de zéro */ }
  if (a) {
    const out: Record<string, unknown> = {};
    if (a.width) out.width = a.width;
    if (a.height) out.height = a.height;
    if (a.frametime !== 1) out.frametime = a.frametime;
    if (a.interpolate) out.interpolate = true;
    if (a.frames.length) out.frames = a.frames.map((f) => (f.time == null ? f.index : { index: f.index, time: f.time }));
    root.animation = out;
  } else delete root.animation;
  return Object.keys(root).length ? JSON.stringify(root, null, 2) : null;
}
export function frameSize(w: number, h: number, a: AnimMeta | null): { fw: number; fh: number; count: number } {
  if (!a) return { fw: w, fh: h, count: 1 };
  const fw = a.width ?? w, fh = a.height ?? (a.width ? h : Math.min(w, h));
  return { fw, fh, count: Math.max(1, Math.floor(h / fh)) };
}
/** Image à afficher à l'instant `tick` (20 par seconde), avec l'image suivante et le mélange si interpolation. */
export function frameAt(a: AnimMeta, count: number, tick: number): { index: number; next: number; mix: number } {
  const seq = a.frames.length ? a.frames : Array.from({ length: count }, (_, index) => ({ index, time: undefined as number | undefined }));
  const t = (f: { time?: number }) => Math.max(1, f.time ?? a.frametime);
  let k = tick % seq.reduce((s, f) => s + t(f), 0);
  for (let i = 0; i < seq.length; i++) {
    if (k < t(seq[i])) return { index: seq[i].index % count, next: seq[(i + 1) % seq.length].index % count, mix: a.interpolate ? k / t(seq[i]) : 0 };
    k -= t(seq[i]);
  }
  return { index: 0, next: 0, mix: 0 };
}
/** Insère, duplique ou retire une image de la bande verticale. */
export function editFrames(b: Buf, fh: number, op: 'duplicate' | 'remove' | 'blank', at: number): Buf {
  const count = Math.floor(b.h / fh);
  const order: (number | null)[] = Array.from({ length: count }, (_, i) => i);
  if (op === 'remove') order.splice(at, 1);
  else order.splice(at + 1, 0, op === 'duplicate' ? at : null);
  const out = newBuf(b.w, order.length * fh);
  order.forEach((s, i) => { if (s != null) writeRect(out, { x: 0, y: i * fh, w: b.w, h: fh }, readRect(b, { x: 0, y: s * fh, w: b.w, h: fh })); });
  return out;
}
