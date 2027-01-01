import { useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Copy, ImagePlus, Pause, Play, Plus, Trash2 } from 'lucide-react';
import { frameSize, orderFrames, orderMeta, sequence, tidy } from '../core/animation';
import { resizeBuf } from '../core/ops';
import { newBuf, readRect, writeRect, type Buf } from '../core/pixels';
import { addLayer } from '../core/layers';
import { engine } from '../state/engine';
import { decodeImage, pickFiles } from '../state/io';
import { setApp, toast, useApp } from '../state/store';
import { Btn, BufThumb, Floating, Toggle } from './bits';

function FrameThumb({ path, i }: { path: string; i: number }) {
  const rev = useApp((s) => s.rev.docs), b = engine.display(path)!, f = frameSize(b.w, b.h, engine.anim(path));
  const part = useMemo(() => ({ ...b, id: `${b.id}-${i}`, rev: 0, h: f.fh, data: b.data.slice(i * f.fh * b.w * 4, (i + 1) * f.fh * b.w * 4) }), [b, i, f.fh, rev]);
  return <BufThumb b={part} size={38} k={rev} />;
}
/** Recompose la bande et la séquence de lecture en une étape annulable. */
function reorder(path: string, label: string, order: (number | null)[], show: number) {
  const d = engine.docs.get(path)!, f = frameSize(d.w, d.h, d.anim);
  engine.edit(label, path, (k) => ({ h: order.length * f.fh, layers: k.layers.map((l) => ({ ...l, buf: l.buf && orderFrames(l.buf, f.fh, order), mask: l.mask && orderFrames(l.mask, f.fh, order) })), anim: { ...k.anim!, frames: orderMeta(k.anim!, order, f.count) } }));
  engine.setFrame(path, Math.min(order.length - 1, Math.max(0, show)));
}
/** Images isolées, GIF exclus : une bande verticale est découpée, le reste devient une image chacune. */
async function importFrames(path: string, at: number) {
  const files = await pickFiles({ accept: 'image/png,image/webp,image/jpeg' });
  if (!files.length) return;
  const d = engine.docs.get(path)!, f = frameSize(d.w, d.h, d.anim), add: Buf[] = [];
  for (const { file } of files.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }))) {
    const b = await decodeImage(file), n = b.h > b.w && b.h % b.w === 0 && f.fw === f.fh ? b.h / b.w : 1, h = b.h / n;
    for (let i = 0; i < n; i++) { const part = newBuf(b.w, h, readRect(b, { x: 0, y: i * h, w: b.w, h })); add.push(part.w === f.fw && part.h === f.fh ? part : resizeBuf(part, f.fw, f.fh, 'nearest')); }
  }
  if ((f.count + add.length) * f.fh > 16384) { toast('Trop d’images : la bande dépasserait 16 384 pixels de haut.', 'error'); return; }
  const order = [...Array.from({ length: at + 1 }, (_, i) => i), ...add.map(() => null), ...Array.from({ length: f.count - at - 1 }, (_, i) => at + 1 + i)];
  engine.edit('Images importées', path, (k) => {
    const h = order.length * f.fh, layers = k.layers.map((l) => ({ ...l, buf: l.buf && orderFrames(l.buf, f.fh, order), mask: l.mask && orderFrames(l.mask, f.fh, order) })), b = newBuf(d.w, h);
    add.forEach((p, i) => writeRect(b, { x: 0, y: (at + 1 + i) * f.fh, w: f.fw, h: f.fh }, p.data));
    const a = addLayer({ ...k, h, layers }, { name: 'Images importées', buf: b });
    return { h, layers: a.layers, activeId: a.id, anim: { ...k.anim!, frames: orderMeta(k.anim!, order, f.count) } };
  });
  engine.setFrame(path, at + 1);
  toast(`${add.length} image${add.length > 1 ? 's' : ''} ajoutée${add.length > 1 ? 's' : ''} sur un nouveau calque.`, 'ok');
}
type Drag = { from: number; to: number; x: number; on: boolean };
function Frames({ path }: { path: string }) {
  useApp((s) => s.rev.docs + s.rev.frame);
  const playing = useApp((s) => s.playing), [drag, show] = useState<Drag | null>(null), held = useRef<Drag | null>(null), setDrag = (d: Drag | null) => { held.current = d; show(d); };
  const d = engine.docs.get(path), a = d?.anim;
  if (!d || !a) return null;
  const f = frameSize(d.w, d.h, a), cur = engine.frameInfo(path)?.index ?? 0, ids = Array.from({ length: f.count }, (_, i) => i), time = (i: number) => a.frames.find((k) => k.index === i)?.time ?? a.frametime;
  const move = (from: number, to: number) => { if (to < 0 || to >= f.count || from === to) return; const o = ids.filter((i) => i !== from); o.splice(to, 0, from); reorder(path, 'Ordre des images', o, to); };
  const overAt = (x: number, y: number) => { const el = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>('[data-frame]'); if (!el) return null; const r = el.getBoundingClientRect(); return +el.dataset.frame! + (x > r.left + r.width / 2 ? 1 : 0); };
  const setTime = (v: number | undefined) => engine.edit('Durée d’une image', path, (k) => { const s = sequence(k.anim!, f.count).map((e) => (e.index === cur ? { ...e, time: v } : e)); return { anim: { ...k.anim!, frames: tidy(s, f.count) } }; });
  const own = a.frames.find((k) => k.index === cur)?.time;
  return <>
    <div className="tl" role="group" aria-label="Images de l’animation">{ids.map((i) => <button key={i} type="button" data-frame={i} aria-label={`Image ${i + 1}`} aria-pressed={i === cur} className={`fr ${i === cur ? 'on' : ''} ${drag?.on && drag.from === i ? 'drag' : ''} ${drag?.on && drag.to === i ? 'into' : ''}`} style={{ minWidth: Math.min(150, 46 + (time(i) / a.frametime - 1) * 16) }} title={`${time(i)} ticks. Glissez pour déplacer.`}
      onClick={() => { if (!held.current?.on) engine.setFrame(path, i); }}
      onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); setDrag({ from: i, to: i, x: e.clientX, on: false }); }}
      onPointerMove={(e) => { const g = held.current; if (!g) return; setDrag({ ...g, on: g.on || Math.abs(e.clientX - g.x) > 8, to: overAt(e.clientX, e.clientY) ?? g.to }); }}
      onPointerUp={() => { const g = held.current; if (g?.on) { move(g.from, g.to > g.from ? g.to - 1 : g.to); setTimeout(() => setDrag(null)); } else setDrag(null); }} onPointerCancel={() => setDrag(null)}><FrameThumb path={path} i={i} /><span>{i + 1}</span></button>)}</div>
    <div className="row wrap"><Btn tip={playing ? 'Pause' : 'Lire l’animation'} on={playing} onClick={() => { engine.tick = 0; setApp({ playing: !playing }); }}>{playing ? <Pause /> : <Play />}</Btn>
      <Btn tip="Dupliquer l’image" onClick={() => reorder(path, 'Ajout d’une image', [...ids.slice(0, cur + 1), cur, ...ids.slice(cur + 1)], cur + 1)}><Copy /></Btn><Btn tip="Ajouter une image vide" onClick={() => reorder(path, 'Ajout d’une image', [...ids.slice(0, cur + 1), null, ...ids.slice(cur + 1)], cur + 1)}><Plus /></Btn><Btn tip="Importer des images" onClick={() => importFrames(path, cur).catch((e) => toast(e.message, 'error'))}><ImagePlus /></Btn>
      <Btn tip="Reculer l’image" disabled={cur === 0} onClick={() => move(cur, cur - 1)}><ChevronLeft /></Btn><Btn tip="Avancer l’image" disabled={cur === f.count - 1} onClick={() => move(cur, cur + 1)}><ChevronRight /></Btn><Btn tip="Supprimer l’image" disabled={f.count < 2} onClick={() => reorder(path, 'Suppression d’une image', ids.filter((i) => i !== cur), cur - 1)}><Trash2 /></Btn></div>
    <label className="field"><span>Durée de l’image {cur + 1} · <small>{own == null ? 'Durée commune' : 'Durée propre'}</small></span><input type="number" min={1} max={1000} value={time(cur)} onChange={(e) => setTime(Math.max(1, +e.target.value || 1))} /></label>
    {own != null && <button type="button" className="link" onClick={() => setTime(undefined)}>Reprendre la durée commune</button>}
  </>;
}
export function AnimSection({ path }: { path: string }) {
  const full = useApp((s) => s.fullStrip), d = engine.doc;
  if (!d) return null;
  const a = d.anim, f = frameSize(d.w, d.h, a), set = (p: object, label = 'Animation') => engine.edit(label, path, (k) => ({ anim: { ...k.anim!, ...p } }));
  if (!a) return <section><h3>Animation</h3><p className="note">{d.h > d.w && d.h % d.w === 0 ? 'Cette texture est une bande verticale : activez l’animation pour la lire image par image.' : 'Transformez cette texture en animation : chaque image s’ajoute sous la précédente.'}</p><button type="button" className="btn" disabled={d.h % d.w !== 0} onClick={() => set({ frametime: 2, interpolate: false, frames: [] }, 'Animation activée')}>Animer cette texture</button></section>;
  const seq = a.frames, pong = seq.length === 2 * f.count - 2 && seq.every((k, i) => k.index === (i < f.count ? i : 2 * f.count - 2 - i)), free = seq.length > 0 && !seq.every((k, i) => k.index === i);
  return <section><h3>Animation <span>{f.count} image{f.count > 1 ? 's' : ''}</span></h3><Frames path={path} />
    <label className="field"><span>Durée commune (ticks)</span><input type="number" min={1} max={1000} value={a.frametime} onChange={(e) => set({ frametime: Math.max(1, +e.target.value || 1) })} /></label>
    <Toggle label="Interpoler entre les images" on={a.interpolate} onChange={(interpolate) => set({ interpolate })} />
    {f.count > 2 && <Toggle label="Lecture aller-retour" on={pong} onChange={(v) => set({ frames: v ? [...Array.from({ length: f.count }, (_, index) => ({ index })), ...Array.from({ length: f.count - 2 }, (_, i) => ({ index: f.count - 2 - i }))] : [] })} />}
    <Toggle label="Montrer toute la bande en 2D" on={full} onChange={(fullStrip) => { setApp({ fullStrip }); engine.setFrame(path, engine.frameInfo(path)?.index ?? 0); }} />
    {free && !pong && <p className="note">Ordre de lecture du pack : {seq.map((k) => k.index + 1).join(', ')} <button type="button" className="link" onClick={() => set({ frames: [] })}>Ordre naturel</button></p>}
    <button type="button" className="link" disabled={f.count > 1} onClick={() => set2(path)}>Retirer l’animation{f.count > 1 && ' (réduisez d’abord à une image)'}</button>
  </section>;
}
const set2 = (path: string) => engine.edit('Animation retirée', path, () => ({ anim: null }));
/** La même frise, en panneau flottant, pour dessiner image par image sans quitter le canevas. */
export function TimelinePanel() {
  useApp((s) => s.rev.docs);
  const open = useApp((s) => s.timeline), p = engine.tex;
  if (!open || !p || !engine.docs.get(p)?.anim) return null;
  return <Floating id="timeline" title="Animation" className="timeline" onClose={() => setApp({ timeline: false })}><div className="tlbody"><Frames path={p} /></div></Floating>;
}
