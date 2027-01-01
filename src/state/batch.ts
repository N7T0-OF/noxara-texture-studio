import { frameSize } from '../core/animation';
import { resizeBuf } from '../core/ops';
import { addLayer, descendants, duplicateLayer, findLayer, type Layer, type TexDoc } from '../core/layers';
import { tintFor } from '../core/library';
import { cloneBuf, filledBuf, hexToRgb, newBuf, readRect, writeRect, type Buf, type Rect } from '../core/pixels';
import type { BlendMode } from '../core/blend';
import type { Quad } from '../core/model';
import { engine } from './engine';
import { setApp, toast } from './store';

type RGB = [number, number, number];
/** Calque copié avec ses réglages, son masque et, pour un groupe, tout son contenu. */
export interface LayerClip { name: string; w: number; h: number; region: Rect; layers: Layer[]; root: string; tint: RGB | null }
export type Faces = 'all' | 'up' | 'sides' | 'down';
export const FACES: Record<Faces, string> = { all: 'Toutes les faces', up: 'Dessus', sides: 'Côtés', down: 'Dessous' };

/** Recadre une image sur une autre texture : même taille à l'identique, sinon au plus proche voisin, sur chaque image d'animation. */
export function fitBuf(b: Buf, from: Rect, d: Pick<TexDoc, 'w' | 'h' | 'anim'>, mul: RGB = [1, 1, 1]): Buf {
  const f = frameSize(d.w, d.h, d.anim);
  let out: Buf;
  if (b.w === d.w && b.h === d.h) out = cloneBuf(b);
  else {
    const crop = newBuf(from.w, from.h, readRect(b, from)), s = from.w === f.fw && from.h === f.fh ? crop : resizeBuf(crop, f.fw, f.fh, 'nearest');
    out = newBuf(d.w, d.h);
    for (let i = 0; i < f.count; i++) writeRect(out, { x: 0, y: i * f.fh, w: f.fw, h: f.fh }, s.data);
  }
  if (mul.some((v) => v !== 1)) for (let i = 0; i < out.data.length; i += 4) for (let c = 0; c < 3; c++) out.data[i + c] = Math.min(255, out.data[i + c] * mul[c]);
  return out;
}
export function copyLayer(): LayerClip | null {
  const d = engine.doc, l = engine.layer;
  if (!d || !l) return null;
  engine.commitFloat();
  const r = duplicateLayer(d.layers, l.id), root = findLayer(r.layers, r.id)!;
  return { name: l.name, w: d.w, h: d.h, region: engine.region(d.path), layers: [{ ...root, parent: null, name: l.name }, ...descendants(r.layers, r.id)], root: r.id, tint: engine.tintOf(d.path) };
}
/** Insère le calque au-dessus du calque actif. `t` : teinte que le jeu appliquera à la destination. */
function insert(d: TexDoc, c: LayerClip, t: RGB | null): Partial<TexDoc> {
  const k = [0, 1, 2].map((i) => (c.tint?.[i] ?? 1) / (t?.[i] ?? 1)) as RGB;
  const top = { ...d, activeId: [...d.layers].reverse().find((l) => !l.parent)!.id }, mark = addLayer(top, { name: c.name }), ids = new Map(c.layers.map((l) => [l.id, l.id === c.root ? mark.id : `${l.id}-${mark.id}`]));
  const copies = c.layers.map((l): Layer => ({ ...l, id: ids.get(l.id)!, parent: l.id === c.root ? null : ids.get(l.parent!)!, locked: false, buf: l.buf && fitBuf(l.buf, c.region, d, k), mask: l.mask && fitBuf(l.mask, c.region, d) }));
  return { layers: mark.layers.flatMap((l) => (l.id === mark.id ? copies : [l])), activeId: mark.id, editMask: false };
}
export function pasteLayer(c: LayerClip) {
  const p = engine.tex, d = p && engine.ensureDoc(p);
  if (!p || !d) return;
  engine.edit('Calque collé', p, (k) => insert(k, c, engine.tintOf(p)));
  if (c.w !== d.w || c.h !== d.h) toast(`Calque adapté de ${c.w} × ${c.h} à ${d.w} × ${d.h}.`);
}

/** Textures visibles sur les faces demandées d'une ressource, avec la teinte que le jeu y applique. */
export async function targets(keys: string[], faces: Faces): Promise<Map<string, RGB | null>> {
  const out = new Map<string, RGB | null>();
  for (const k of keys) {
    const r = engine.byKey.get(k);
    if (!r) continue;
    const quads: Quad[] = engine.quadsFor(r, (p) => engine.size(p), () => null).quads, hex = r.kind === 'block' ? tintFor(r.id) : null;
    const ok = (q: Quad) => faces === 'all' || !q.dir || (faces === 'sides' ? q.dir !== 'up' && q.dir !== 'down' : q.dir === faces);
    for (const q of quads) if (ok(q) && engine.exists(q.tex) && !out.has(q.tex)) out.set(q.tex, hex && q.tint >= 0 ? (hexToRgb(hex).map((v) => v / 255) as RGB) : null);
  }
  return out;
}
/** Charge les textures par petits groupes, puis applique tout en une seule étape annulable. */
async function each(label: string, to: Map<string, RGB | null>, fn: (d: TexDoc, t: RGB | null) => Partial<TexDoc> | null): Promise<number> {
  const paths = [...to.keys()];
  setApp({ busy: { text: 'Application…', progress: 0 } });
  try {
    for (let i = 0; i < paths.length; i += 16) { await Promise.all(paths.slice(i, i + 16).map((p) => engine.loadTexture(p))); setApp({ busy: { text: 'Application…', progress: i / paths.length } }); }
    let n = 0;
    for (const p of paths) if (engine.ensureDoc(p)) { n++; void engine.keepVersion(p, `Avant « ${label} »`); }
    engine.history.group(label, () => { for (const p of paths) engine.edit(label, p, (d) => fn(d, to.get(p)!)); });
    return n;
  } finally { setApp({ busy: null }); }
}
export const applyLayer = (c: LayerClip, to: Map<string, RGB | null>) => each(`Calque « ${c.name} » sur ${to.size} textures`, to, (d, t) => insert(d, c, t));
/** Couleur posée en calque écrêté : la texture reste visible dessous et le calque se règle ensuite. */
export const applyColor = (hex: string, blend: BlendMode, opacity: number, to: Map<string, RGB | null>) => each(`Couleur sur ${to.size} textures`, to, (d, t) => {
  const top = { ...d, activeId: [...d.layers].reverse().find((l) => !l.parent)!.id }, c = hexToRgb(hex).map((v, i) => Math.min(255, Math.round(v / (blend === 'multiply' ? 1 : t?.[i] ?? 1)))) as RGB;
  const a = addLayer(top, { name: 'Couleur', buf: filledBuf(d.w, d.h, [...c, 255]) });
  return { layers: a.layers.map((l) => (l.id === a.id ? { ...l, blend, opacity, clip: true } : l)), activeId: a.id, editMask: false };
});
export async function resetMany(keys: string[]) {
  const paths = keys.flatMap((k) => engine.byKey.get(k)?.textures ?? []).filter((p, i, a) => a.indexOf(p) === i && engine.rec?.tags[p]?.modified);
  for (const p of paths) { await engine.loadTexture(p); engine.ensureDoc(p); }
  const from = engine.history.pos;
  for (const p of paths) await engine.resetDoc(p);
  engine.history.merge('Retour à l’original', from);
  return paths.length;
}
