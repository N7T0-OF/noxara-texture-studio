import { fullRect, getPx, hexToRgb, rgbToHex, type Rect, type RGBA } from '../core/pixels';
import { Stroke, walk2D } from '../core/stroke';
import { tintBuf, combineSel, flipBuf, floodMask, gradientColor, invertSel, liftSelection, paintMask, polySel, rectSel, renderFloat, shiftBuf, type Float } from '../core/ops';
import { addLayer, newMask } from '../core/layers';
import { newBuf, type Buf } from '../core/pixels';
import { grabFace, putFace } from '../core/face';
import type { Quad, V3 } from '../core/model';
import { walk3D, type Hit } from '../core/surface';
import { dabRadius, type Brush } from '../core/brush';
import { engine } from './engine';
import { imageToLayer } from './io';
import { app, bump, curBrush, isStroke, openDialog, setApp, toast, useColor } from './store';

export interface Info { pressure: number; shift: boolean; alt: boolean; type: string }
export interface Pt { x: number; y: number }
export type Preview = { kind: 'rect' | 'lasso' | 'gradient'; pts: Pt[] } | null;

const pressureOf = (i: Info) => (i.type === 'pen' ? Math.pow(Math.min(1, Math.max(0.01, i.pressure)), app().pressureCurve) : 1);
const rgba = (hex: string): RGBA => [...hexToRgb(hex), 255];
/** Couleur à écrire pour que le jeu, une fois sa teinte appliquée, montre celle choisie. */
export const rawColor = (hex: string, path: string): RGBA => { const c = rgba(hex), t = engine.tintOf(path); if (t) for (let i = 0; i < 3; i++) c[i] = Math.min(255, Math.round(c[i] / t[i])); return c; };
/** Vrai si aucune valeur de texture ne peut donner cette couleur sous la teinte du biome. */
export const outOfTint = (hex: string, t: [number, number, number]) => hexToRgb(hex).some((v, i) => v / t[i] > 257);

/** Traduit les gestes, en coordonnées de texture, en opérations sur le calque actif. */
class Tools {
  preview: Preview = null;
  hover: Pt | null = null;
  private stroke: Stroke | null = null;
  private brush: Brush | null = null;
  private last: Pt & { p: number } = { x: 0, y: 0, p: 1 };
  private raw: Pt & { p: number } = { x: 0, y: 0, p: 1 };
  private rest = 0;
  private start: Pt | null = null;
  private path = '';
  private clip: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private moving: { before: Uint8ClampedArray; moved: boolean } | null = null;
  private lineFrom = new Map<string, Pt>();
  private warned = '';

  /**
   * Certaines couleurs n'existent pas sous la teinte du biome. Avant la première, on demande quoi
   * faire, une fois par ressource : mieux vaut un choix qu'un rose devenu brun.
   */
  private tintAsk(colors: string[]): boolean {
    const r = engine.res, p = engine.model.quads.find((q) => q.tint >= 0)?.tex, t = p ? engine.tintOf(p) : null;
    if (!r || !t || engine.rec?.keepTint?.includes(r.key) || !colors.some((c) => outOfTint(c, t))) return false;
    openDialog('tint', colors.find((c) => outOfTint(c, t)));
    return true;
  }
  get drawing() { return !!this.stroke; }

  // --- Traits : communs à la 2D et à la 3D ---
  private begin(): Stroke {
    engine.commitAdjust();
    if (app().compare) void engine.setCompare(false);
    if (app().playing) { for (const q of engine.model.quads) { const f = engine.frameInfo(q.tex); if (f && f.count > 1) engine.frames.set(q.tex, f.index); } setApp({ playing: false }); }
    this.warned = '';
    this.brush = curBrush();
    const regions = new Map<string, Rect>();
    return (this.stroke = new Stroke(this.brush, rgba(app().primary), app().tool === 'eraser', (path) => {
      if (engine.sel && engine.sel.path !== path) return null;
      const t = engine.paintTarget(path);
      if (typeof t === 'string') { this.complain(t, path); return null; }
      if (!regions.has(path)) regions.set(path, engine.region(path));
      return { path, buf: t.buf, alphaLock: t.alphaLock, isMask: t.isMask, clip: regions.get(path), sel: engine.sel?.mask, tint: engine.tintOf(path) };
    }, app().tool === 'smudge'));
  }
  private complain(why: string, path: string) {
    if (this.warned === why) return;
    this.warned = why;
    const d = engine.docs.get(path), l = d?.layers.find((k) => k.id === d.activeId);
    toast(why, 'info', l?.locked ? { label: 'Nouveau calque', run: () => engine.edit('Nouveau calque', path, (k) => { const a = addLayer(k); return { layers: a.layers, activeId: a.id }; }) } : undefined);
  }
  private show() { for (const c of this.stroke!.flush()) engine.refresh(c.path, c.rect); }
  private finishStroke() {
    const s = this.stroke;
    if (!s) return;
    this.stroke = null;
    const p = s.finish();
    engine.pushPatches(({ eraser: 'Gomme', smudge: 'Estompe' } as Record<string, string>)[app().tool] ?? this.brush!.name, p);
    if (p.length && app().tool === 'brush') useColor(app().primary);
  }
  cancel() {
    if (this.stroke) { for (const p of this.stroke.cancel()) engine.refresh(p, fullRect(engine.docs.get(p)!)); this.stroke = null; }
    if (this.moving) { const t = engine.paintTarget(this.path); if (typeof t !== 'string') { t.buf.data.set(this.moving.before); t.buf.rev++; engine.refresh(this.path, fullRect(t.buf)); } this.moving = null; }
    this.preview = null;
    this.start = null;
    bump('sel');
  }
  private smooth(x: number, y: number, p: number) {
    const k = 1 - (this.brush?.smoothing ?? 0);
    this.raw = { x, y, p };
    return { x: this.last.x + (x - this.last.x) * k, y: this.last.y + (y - this.last.y) * k, p };
  }
  private mirrors(r: Rect) {
    const { symX, symY } = app(), mx = (x: number) => 2 * r.x + r.w - x, my = (y: number) => 2 * r.y + r.h - y;
    const out: ((x: number, y: number) => [number, number])[] = [];
    if (symX) out.push((x, y) => [mx(x), y]);
    if (symY) out.push((x, y) => [x, my(y)]);
    if (symX && symY) out.push((x, y) => [mx(x), my(y)]);
    return out;
  }

  // --- 2D ---
  down(path: string, p: Pt, i: Info, clip = engine.region(path)) {
    engine.commitAdjust();
    this.path = path;
    this.clip = clip;
    this.start = p;
    const s = app(), tool = i.alt && (s.tool === 'brush' || s.tool === 'fill') ? 'picker' : s.tool;
    if (tool !== 'transform') engine.commitFloat();
    if ((tool === 'brush' || tool === 'fill' || tool === 'gradient') && this.tintAsk(tool === 'gradient' && s.gradTo === 'secondary' ? [s.primary, s.secondary] : [s.primary])) { this.start = null; return; }
    if (isStroke(tool)) {
      const st = this.begin(), pr = pressureOf(i), from = i.shift && this.lineFrom.get(path);
      const mir = this.mirrors(clip);
      if (from) this.rest = walk2D(this.brush!, from.x, from.y, p.x, p.y, pr, pr, 0, (x, y, k) => st.dab2D(path, x, y, k, mir));
      st.dab2D(path, p.x, p.y, pr, mir);
      this.rest = 0;
      this.last = this.raw = { ...p, p: pr };
      this.show();
    } else if (tool === 'picker') this.pick(path, p);
    else if (tool === 'fill') this.fill(path, p, clip);
    else if (tool === 'select' && s.selShape === 'wand') this.wand(path, p, i, clip);
    else if (tool === 'select') this.preview = { kind: s.selShape === 'lasso' ? 'lasso' : 'rect', pts: [p, p] };
    else if (tool === 'gradient') this.preview = { kind: 'gradient', pts: [p, p] };
    else if (tool === 'move') {
      const t = engine.paintTarget(path);
      if (typeof t === 'string') { this.warned = ''; this.complain(t, path); this.start = null; } else this.moving = { before: t.buf.data.slice(), moved: false };
    }
  }
  move(p: Pt, i: Info) {
    if (!this.start) return;
    if (this.stroke) {
      const q = this.smooth(p.x, p.y, pressureOf(i)), st = this.stroke, mir = this.mirrors(this.clip);
      this.rest = walk2D(this.brush!, this.last.x, this.last.y, q.x, q.y, this.last.p, q.p, this.rest, (x, y, k) => st.dab2D(this.path, x, y, k, mir));
      this.last = q;
      this.show();
    } else if (this.preview) {
      let q = p;
      if (i.shift && this.preview.kind !== 'lasso') {
        const dx = p.x - this.start.x, dy = p.y - this.start.y, m = Math.max(Math.abs(dx), Math.abs(dy));
        if (this.preview.kind === 'rect') q = { x: this.start.x + Math.sign(dx) * m, y: this.start.y + Math.sign(dy) * m };
        else { const a = (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI) / 4, L = Math.hypot(dx, dy); q = { x: this.start.x + Math.cos(a) * L, y: this.start.y + Math.sin(a) * L }; }
      }
      this.preview = { ...this.preview, pts: this.preview.kind === 'lasso' ? [...this.preview.pts, q] : [this.start, q] };
    } else if (this.moving) this.moveLayer(p);
    else if (app().tool === 'picker' || i.alt) this.pick(this.path, p);
  }
  up() {
    if (!this.start) return;
    if (this.stroke) {
      if (this.brush!.smoothing && (this.raw.x !== this.last.x || this.raw.y !== this.last.y)) {
        const st = this.stroke, mir = this.mirrors(this.clip);
        walk2D(this.brush!, this.last.x, this.last.y, this.raw.x, this.raw.y, this.last.p, this.raw.p, this.rest, (x, y, k) => st.dab2D(this.path, x, y, k, mir));
      }
      this.lineFrom.set(this.path, this.raw);
      this.finishStroke();
    } else if (this.preview) {
      const pv = this.preview;
      this.preview = null;
      if (pv.kind === 'gradient') this.gradient(this.path, pv.pts[0], pv.pts[1]);
      else this.select(pv);
    } else if (this.moving) {
      const t = engine.paintTarget(this.path), m = this.moving;
      this.moving = null;
      if (m.moved && typeof t !== 'string') engine.patchFrom('Déplacement', this.path, t.buf, m.before);
    }
    this.start = null;
  }

  // --- 3D : mêmes outils ; seul le trait de pinceau suit la surface ---
  strokeBegin3D(h: Hit, i: Info, x: number, y: number) {
    if (app().tool === 'brush' && this.tintAsk([app().primary])) return;
    this.path = h.quad.tex;
    this.begin();
    this.last = this.raw = { x, y, p: pressureOf(i) };
  }
  stroke3D(x: number, y: number, i: Info, ray: (x: number, y: number) => { o: V3; d: V3 }, pxPerUnit: number, first: boolean) {
    if (!this.stroke) return;
    const q = first ? this.last : this.smooth(x, y, pressureOf(i)), s = app();
    const mir = [...(s.symX ? [0 as const] : []), ...(s.symY ? [2 as const] : [])];
    walk3D(this.stroke, engine.model, this.last, q, ray, pxPerUnit, engine.texInfo, this.path, mir, first);
    this.last = q;
    this.show();
  }
  strokeEnd3D() { this.finishStroke(); this.start = null; }
  /** Zone d'une face dans sa texture, pour limiter remplissage et dégradé à la face touchée. */
  faceRect(q: Quad): Rect {
    const i = engine.texInfo(q.tex)!, xs = [q.uv[0] * i.w, q.uv[2] * i.w], ys = [q.uv[1] * i.h + i.oy, q.uv[3] * i.h + i.oy];
    const x = Math.floor(Math.min(...xs) + 1e-6), y = Math.floor(Math.min(...ys) + 1e-6);
    return { x, y, w: Math.ceil(Math.max(...xs) - 1e-6) - x, h: Math.ceil(Math.max(...ys) - 1e-6) - y };
  }

  // --- Outils ponctuels ---
  pickAt(path: string, p: Pt) { this.pick(path, p); }
  private pick(path: string, p: Pt) {
    const b = engine.display(path), x = Math.floor(p.x), y = Math.floor(p.y);
    if (!b || x < 0 || y < 0 || x >= b.w || y >= b.h) return;
    const [r, g, c, a] = getPx(b, x, y);
    const t = engine.tintOf(path) ?? [1, 1, 1];
    if (a) setApp({ primary: rgbToHex(Math.round(r * t[0]), Math.round(g * t[1]), Math.round(c * t[2])) });
  }
  private sample(path: string) { const t = engine.paintTarget(path); return app().sampleAll || typeof t === 'string' ? engine.display(path)! : t.buf; }
  private fill(path: string, p: Pt, clip: Rect) {
    const t = engine.paintTarget(path), s = app();
    if (typeof t === 'string') { this.warned = ''; this.complain(t, path); return; }
    const m = floodMask(this.sample(path), Math.floor(p.x), Math.floor(p.y), s.tolerance, s.contiguous, clip);
    const sel = engine.sel?.mask, before = t.buf.data.slice(), c = t.isMask ? rgba(s.primary) : rawColor(s.primary, path);
    c[3] = curBrush().opacity * 255;
    paintMask(t.buf, (k) => (sel ? Math.min(m[k], sel[k]) : m[k]), () => [...c], clip, t.alphaLock, t.isMask);
    engine.patchFrom('Remplissage', path, t.buf, before);
    useColor(s.primary);
  }
  private gradient(path: string, a: Pt, b: Pt) {
    const t = engine.paintTarget(path), s = app();
    if (typeof t === 'string') { this.warned = ''; this.complain(t, path); return; }
    if (Math.hypot(b.x - a.x, b.y - a.y) < 0.5) return;
    const c0 = rawColor(s.primary, path), c1: RGBA = s.gradTo === 'transparent' ? [c0[0], c0[1], c0[2], 0] : rawColor(s.secondary, path);
    const g = gradientColor([a.x, a.y], [b.x, b.y], c0, c1, s.gradKind, s.gradDither), sel = engine.sel?.mask, before = t.buf.data.slice();
    paintMask(t.buf, (k) => (sel ? sel[k] : 255), g, this.clip, t.alphaLock, t.isMask);
    engine.patchFrom('Dégradé', path, t.buf, before);
  }
  private select(pv: NonNullable<Preview>) {
    const b = engine.display(this.path)!, [p, q] = pv.pts;
    if (pv.kind === 'rect' && Math.abs(p.x - q.x) < 0.3 && Math.abs(p.y - q.y) < 0.3) { engine.setSel(null); return; }
    let m: Uint8Array;
    if (pv.kind === 'rect') {
      const x = Math.floor(Math.min(p.x, q.x)), y = Math.floor(Math.min(p.y, q.y));
      m = rectSel(b.w, b.h, { x, y, w: Math.ceil(Math.max(p.x, q.x)) - x, h: Math.ceil(Math.max(p.y, q.y)) - y });
    } else m = polySel(b.w, b.h, pv.pts.map((k) => [k.x, k.y]));
    const c = rectSel(b.w, b.h, this.clip);
    for (let i = 0; i < m.length; i++) m[i] &= c[i];
    engine.setSel(combineSel(engine.sel?.mask ?? null, m, app().selMode));
  }
  private wand(path: string, p: Pt, i: Info, clip: Rect) {
    const s = app(), m = floodMask(this.sample(path), Math.floor(p.x), Math.floor(p.y), s.tolerance, s.contiguous, clip);
    engine.setSel(combineSel(engine.sel?.mask ?? null, m, i.shift ? 'add' : s.selMode));
  }
  private moveLayer(p: Pt) {
    const t = engine.paintTarget(this.path), m = this.moving!, s = app();
    if (typeof t === 'string') return;
    const dx = Math.round(p.x - this.start!.x), dy = Math.round(p.y - this.start!.y), sel = engine.sel?.mask ?? null;
    const src = { ...t.buf, data: m.before };
    let out: Uint8ClampedArray;
    if (sel) { const f = liftSelection(src, sel, this.clip); if (!f) return; f.cx += dx; f.cy += dy; out = renderFloat(f, this.clip).data; }
    else out = shiftBuf(src, dx, dy, this.clip, s.wrapMove).data;
    t.buf.data.set(out);
    t.buf.rev++;
    m.moved = dx !== 0 || dy !== 0;
    engine.refresh(this.path, this.clip);
  }

  // --- Sélection et presse-papiers ---
  selectAll() { const b = engine.tex && engine.display(engine.tex); if (b) engine.setSel(rectSel(b.w, b.h, engine.region(engine.tex!))); }
  invert() {
    const b = engine.tex && engine.display(engine.tex);
    if (!b) return;
    const r = rectSel(b.w, b.h, engine.region(engine.tex!));
    engine.setSel(engine.sel ? combineSel(null, invertSel(engine.sel.mask).map((v, i) => v & r[i]), 'replace') : r);
  }
  private activeBuf() { engine.commitAdjust(); const t = engine.tex ? engine.paintTarget(engine.tex) : 'Aucune texture.'; if (typeof t === 'string') { toast(t); return null; } return t; }
  clear(label = 'Effacement') {
    const t = this.activeBuf();
    if (!t) return;
    const before = t.buf.data.slice(), r = engine.region(engine.tex!), m = engine.sel?.mask;
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) { const k = y * t.buf.w + x; if (!m || m[k]) { if (t.isMask) t.buf.data.fill(0, k * 4, k * 4 + 3); else t.buf.data.fill(0, k * 4, k * 4 + 4); } }
    engine.patchFrom(label, engine.tex!, t.buf, before);
  }
  fillSelection() {
    const t = this.activeBuf();
    if (!t) return;
    const before = t.buf.data.slice(), m = engine.sel?.mask, c = rawColor(app().primary, engine.tex!);
    paintMask(t.buf, (k) => (m ? m[k] : 255), () => [...c], engine.region(engine.tex!), t.alphaLock, t.isMask);
    engine.patchFrom('Remplissage', engine.tex!, t.buf, before);
  }
  copy(merged = false) {
    if (!engine.tex) return;
    const t = engine.paintTarget(engine.tex), src = merged || typeof t === 'string' ? engine.display(engine.tex)! : t.buf;
    const f = liftSelection(src, engine.sel?.mask ?? null, engine.region(engine.tex));
    if (!f) { toast('Rien à copier sur ce calque.'); return; }
    const r = engine.region(engine.tex), b = newBuf(r.w, r.h);
    const p = { ...f, base: newBuf(r.w, r.h), cx: f.cx - r.x, cy: f.cy - r.y };
    b.data.set(renderFloat(p, fullRect(b)).data);
    engine.clipboard = b;
    toast('Copié. Collez sur n’importe quelle texture.', 'ok');
  }
  /** Copie une face telle qu'on la voit, pour la poser sur une autre, même d'un autre bloc. */
  faceClip: Buf | null = null;
  copyFace(i: number) { const q = engine.model.quads[i], b = q && engine.display(q.tex), f = q && engine.texInfo(q.tex); if (!b || !f) return; const t = engine.tintOf(q.tex); this.faceClip = grabFace(q, t ? tintBuf(b, t) : b, f); bump('sel'); toast('Face copiée. Choisissez une autre face pour la coller.', 'ok'); }
  pasteFace(i: number) {
    const q = engine.model.quads[i], f = q && engine.texInfo(q.tex), c = this.faceClip;
    if (!q || !f || !c) return;
    const t = engine.tintOf(q.tex), img = t ? tintBuf(c, t.map((v) => 1 / v) as [number, number, number]) : c;
    engine.edit('Face collée', q.tex, (d) => { const o = newBuf(d.w, d.h); putFace(q, img, o, f); const top = { ...d, activeId: [...d.layers].reverse().find((l) => !l.parent)!.id }, a = addLayer(top, { name: 'Face collée', buf: o }); return { layers: a.layers, activeId: a.id, editMask: false }; });
  }
  cut() { this.copy(); this.clear('Couper'); }
  async paste() { if (engine.clipboard && engine.tex) await imageToLayer(engine.tex, engine.clipboard, 'Collage'); }
  addMask() {
    const d = engine.doc, l = engine.layer;
    if (!d || !l) return;
    const m = newMask(d), sel = engine.sel?.mask;
    if (sel) for (let i = 0; i < sel.length; i++) if (!sel[i]) m.data.fill(0, i * 4, i * 4 + 3);
    engine.edit('Ajout d’un masque', d.path, () => ({ layers: d.layers.map((k) => (k.id === l.id ? { ...k, mask: m, maskOn: true } : k)), editMask: true }));
  }

  // --- Transformation ---
  beginTransform() {
    engine.commitAdjust();
    if (engine.float || !engine.tex) return;
    const t = engine.paintTarget(engine.tex);
    if (typeof t === 'string') { this.warned = ''; this.complain(t, engine.tex); return; }
    const region = engine.region(engine.tex), f = liftSelection(t.buf, engine.sel?.path === engine.tex ? engine.sel.mask : null, region);
    if (!f) { toast('Ce calque est vide : rien à transformer.'); return; }
    engine.float = { path: engine.tex, layerId: t.layer.id, f, before: { ...t.buf, data: t.buf.data.slice() }, region };
    bump('sel');
  }
  setFloat(p: Partial<Float>) {
    const s = engine.float;
    if (!s) return;
    Object.assign(s.f, p);
    const t = engine.paintTarget(s.path);
    if (typeof t === 'string') return;
    t.buf.data.set(renderFloat(s.f, s.region).data);
    t.buf.rev++;
    engine.refresh(s.path, s.region);
    bump('sel');
  }
  flip(axis: 'h' | 'v') {
    if (engine.float) { const { sx, sy } = engine.float.f; this.setFloat(axis === 'h' ? { sx: -sx } : { sy: -sy }); return; }
    const t = this.activeBuf();
    if (!t) return;
    const before = t.buf.data.slice();
    t.buf.data.set(flipBuf(t.buf, axis, engine.region(engine.tex!)).data);
    engine.patchFrom(axis === 'h' ? 'Miroir horizontal' : 'Miroir vertical', engine.tex!, t.buf, before);
  }
  rotate90(dir: 1 | -1) {
    const own = !engine.float;
    if (own) this.beginTransform();
    if (!engine.float) return;
    this.setFloat({ rot: engine.float.f.rot + (dir * Math.PI) / 2 });
    if (own && app().tool !== 'transform') engine.commitFloat();
  }
  brushRadius() { return dabRadius(curBrush(), 1); }
}
export const tools = new Tools();
