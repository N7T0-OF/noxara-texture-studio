import { blendPixel, type BlendMode } from './blend';
import { cloneBuf, filledBuf, fullRect, newBuf, uid, writeRect, type Buf, type Rect } from './pixels';
import type { AnimMeta } from './animation';

export interface Layer {
  id: string;
  type: 'raster' | 'group';
  name: string;
  visible: boolean;
  locked: boolean;
  opacity: number;
  blend: BlendMode;
  alphaLock: boolean;
  /** Écrêté sur le calque du dessous. */
  clip: boolean;
  parent: string | null;
  collapsed?: boolean;
  /** Calque « Texture originale ». */
  source?: boolean;
  buf?: Buf;
  /** Masque en niveaux de gris : blanc = visible, noir = caché. */
  mask?: Buf | null;
  maskOn?: boolean;
}
/** Une texture du projet. `layers` va du bas vers le haut ; un groupe référence ses enfants par `parent`. */
export interface TexDoc {
  path: string;
  w: number;
  h: number;
  layers: Layer[];
  activeId: string;
  editMask: boolean;
  anim: AnimMeta | null;
  srcHash: string;
  modified: boolean;
}

export const makeLayer = (name: string, buf: Buf, extra: Partial<Layer> = {}): Layer => ({
  id: uid(), type: 'raster', name, visible: true, locked: false, opacity: 1, blend: 'normal', alphaLock: false, clip: false, parent: null, buf, ...extra,
});
export const makeGroup = (name: string, parent: string | null = null): Layer => ({
  id: uid(), type: 'group', name, visible: true, locked: false, opacity: 1, blend: 'normal', alphaLock: false, clip: false, parent,
});

export const findLayer = (ls: Layer[], id: string) => ls.find((l) => l.id === id);
export const childrenOf = (ls: Layer[], parent: string | null) => ls.filter((l) => l.parent === parent);
export function descendants(ls: Layer[], id: string): Layer[] {
  return childrenOf(ls, id).flatMap((c) => [c, ...descendants(ls, c.id)]);
}
/** Verrouillé lui-même ou par un de ses groupes. */
export function isLocked(ls: Layer[], l: Layer): boolean {
  return l.locked || (l.parent ? isLocked(ls, findLayer(ls, l.parent)!) : false);
}
export function isShown(ls: Layer[], l: Layer): boolean {
  return l.visible && (l.parent ? isShown(ls, findLayer(ls, l.parent)!) : true);
}

function render(ls: Layer[], parent: string | null, r: Rect): Uint8ClampedArray {
  const acc = new Uint8ClampedArray(r.w * r.h * 4);
  let base: Uint8Array | null = null;
  for (const l of ls) {
    if (l.parent !== parent) continue;
    if (!l.clip) base = l.visible ? new Uint8Array(r.w * r.h) : null;
    if (!l.visible || (l.clip && !base)) continue;
    let src: Uint8ClampedArray, sw: number, ox: number, oy: number;
    if (l.type === 'group') { src = render(ls, l.id, r); sw = r.w; ox = oy = 0; }
    else { src = l.buf!.data; sw = l.buf!.w; ox = r.x; oy = r.y; }
    const mask = l.mask && l.maskOn !== false ? l.mask : null;
    const plain = l.blend === 'normal';
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
      const s = ((y + oy) * sw + x + ox) * 4, k = y * r.w + x;
      let a = (src[s + 3] / 255) * l.opacity;
      if (mask) a *= mask.data[((y + r.y) * mask.w + x + r.x) * 4] / 255;
      if (l.clip) a *= base![k] / 255; else base![k] = a * 255;
      const i = k * 4;
      if (plain && a === 1) { acc[i] = src[s]; acc[i + 1] = src[s + 1]; acc[i + 2] = src[s + 2]; acc[i + 3] = 255; }
      else blendPixel(acc, i, src[s], src[s + 1], src[s + 2], a, l.blend);
    }
  }
  return acc;
}
export const compositeRect = (ls: Layer[], r: Rect) => render(ls, null, r);
export function composite(d: { w: number; h: number; layers: Layer[] }): Buf {
  return newBuf(d.w, d.h, render(d.layers, null, fullRect(d)));
}

// --- Opérations de structure : toutes renvoient un nouveau tableau, l'historique garde l'ancien. ---

const nextName = (ls: Layer[], base: string) => {
  let n = 1;
  while (ls.some((l) => l.name === `${base} ${n}`)) n++;
  return `${base} ${n}`;
};
/** Insère juste au-dessus de `ref` (au-dessus de tout son sous-arbre si c'est un groupe). */
function insertAbove(ls: Layer[], ref: string | null, add: Layer[]): Layer[] {
  if (!ref) return [...ls, ...add];
  const ids = new Set([ref, ...descendants(ls, ref).map((l) => l.id)]);
  let i = -1;
  ls.forEach((l, k) => { if (ids.has(l.id)) i = k; });
  return [...ls.slice(0, i + 1), ...add, ...ls.slice(i + 1)];
}
export function addLayer(d: TexDoc, opts: { name?: string; buf?: Buf; group?: boolean } = {}): { layers: Layer[]; id: string } {
  const act = findLayer(d.layers, d.activeId);
  const parent = act?.parent ?? null;
  const l = opts.group
    ? makeGroup(opts.name ?? nextName(d.layers, 'Groupe'), parent)
    : makeLayer(opts.name ?? nextName(d.layers, 'Calque'), opts.buf ?? newBuf(d.w, d.h), { parent });
  return { layers: insertAbove(d.layers, act?.id ?? null, [l]), id: l.id };
}
export function duplicateLayer(ls: Layer[], id: string): { layers: Layer[]; id: string } {
  const src = findLayer(ls, id)!;
  const map = new Map<string, string>();
  const all = [src, ...descendants(ls, id)];
  for (const l of all) map.set(l.id, uid());
  const copy = ls.filter((l) => map.has(l.id)).map((l) => ({
    ...l, id: map.get(l.id)!, parent: l === src ? l.parent : map.get(l.parent!)!, source: false,
    name: l === src ? `${l.name} copie` : l.name, locked: l === src ? false : l.locked,
    buf: l.buf && cloneBuf(l.buf), mask: l.mask && cloneBuf(l.mask),
  }));
  return { layers: insertAbove(ls, id, copy), id: map.get(id)! };
}
export function removeLayer(ls: Layer[], id: string): Layer[] {
  const dead = new Set([id, ...descendants(ls, id).map((l) => l.id)]);
  return ls.filter((l) => !dead.has(l.id));
}
export const patchLayer = (ls: Layer[], id: string, p: Partial<Layer>) => ls.map((l) => (l.id === id ? { ...l, ...p } : l));

export type DropPos = 'above' | 'below' | 'into';
export function moveLayer(ls: Layer[], id: string, target: string, pos: DropPos): Layer[] {
  const moving = [findLayer(ls, id)!, ...descendants(ls, id)];
  if (moving.some((l) => l.id === target)) return ls;
  const t = findLayer(ls, target);
  if (!t) return ls;
  const into = pos === 'into' && t.type === 'group';
  const ids = new Set(moving.map((l) => l.id));
  const block = ls.filter((l) => ids.has(l.id)).map((l) => (l.id === id ? { ...l, parent: into ? t.id : t.parent } : l));
  const rest = ls.filter((l) => !ids.has(l.id));
  if (pos === 'below') {
    const sub = new Set([target, ...descendants(rest, target).map((l) => l.id)]);
    const i = rest.findIndex((l) => sub.has(l.id));
    return [...rest.slice(0, i), ...block, ...rest.slice(i)];
  }
  return insertAbove(rest, target, block);
}
export function groupLayer(ls: Layer[], id: string): { layers: Layer[]; id: string } {
  const l = findLayer(ls, id)!;
  const g = makeGroup(nextName(ls, 'Groupe'), l.parent);
  const out = insertAbove(ls, id, [g]);
  return { layers: patchLayer(out, id, { parent: g.id, clip: false }), id: g.id };
}
export function ungroup(ls: Layer[], id: string): Layer[] {
  const g = findLayer(ls, id)!;
  return ls.filter((l) => l.id !== id).map((l) => (l.parent === id ? { ...l, parent: g.parent } : l));
}
/** Aplatit un sous-ensemble en un seul calque, sans tenir compte de ce qui est en dessous. */
function flattenLayers(d: { w: number; h: number }, ls: Layer[]): Buf {
  return newBuf(d.w, d.h, render(ls, null, { x: 0, y: 0, w: d.w, h: d.h }));
}
export function layerBelow(ls: Layer[], id: string): Layer | null {
  const sib = childrenOf(ls, findLayer(ls, id)!.parent);
  return sib[sib.findIndex((l) => l.id === id) - 1] ?? null;
}
export function mergeDown(d: TexDoc, id: string): { layers: Layer[]; id: string } | null {
  const top = findLayer(d.layers, id)!, below = layerBelow(d.layers, id);
  if (!below || below.type === 'group') return null;
  const sub = descendants(d.layers, id);
  const buf = flattenLayers(d, [{ ...below, parent: null, clip: false, blend: 'normal', visible: true }, { ...top, parent: null }, ...sub]);
  const merged: Layer = { ...below, id: uid(), buf, opacity: 1, mask: null, source: false, locked: false, visible: true };
  return { layers: removeLayer(d.layers, id).map((l) => (l.id === below.id ? merged : l)), id: merged.id };
}
export function mergeGroup(d: TexDoc, id: string): { layers: Layer[]; id: string } {
  const g = findLayer(d.layers, id)!;
  const buf = flattenLayers(d, d.layers.filter((l) => l.parent === id || descendants(d.layers, id).includes(l)).map((l) => (l.parent === id ? { ...l, parent: null } : l)));
  const kids = new Set(descendants(d.layers, id).map((l) => l.id));
  return { layers: d.layers.filter((l) => !kids.has(l.id)).map((l) => (l.id === id ? { ...g, type: 'raster' as const, buf } : l)), id };
}
export function flattenVisible(d: TexDoc): { layers: Layer[]; id: string } {
  const l = makeLayer('Texture aplatie', composite(d));
  return { layers: [l], id: l.id };
}
export const newMask = (d: { w: number; h: number }) => filledBuf(d.w, d.h, [255, 255, 255, 255]);
/** Applique définitivement le masque à l'alpha du calque. */
export function applyMask(l: Layer): Layer {
  const buf = cloneBuf(l.buf!);
  for (let i = 0; i < buf.data.length; i += 4) buf.data[i + 3] = (buf.data[i + 3] * l.mask!.data[i]) / 255;
  return { ...l, buf, mask: null };
}

export function newDoc(path: string, src: Buf, anim: AnimMeta | null, srcHash: string): TexDoc {
  const base = makeLayer('Texture originale', cloneBuf(src), { locked: true, source: true });
  const draw = makeLayer('Calque 1', newBuf(src.w, src.h));
  return { path, w: src.w, h: src.h, layers: [base, draw], activeId: draw.id, editMask: false, anim, srcHash, modified: false };
}
export { writeRect };
