import { useEffect, useRef } from 'react';
import { floatCorners } from '../core/ops';
import { engine } from '../state/engine';
import { app, curBrush, setApp, useApp, isStroke } from '../state/store';
import { faceUV } from '../core/modeledit';
import type { Dir } from '../core/model';
import { modeler } from '../state/modeler';
import { tools, type Pt } from '../state/tools';
import { bindGestures } from './gestures';
import { bufCanvas, tintedCanvas } from './thumbs';

interface View { k: number; x: number; y: number; rot: number }
export const view2d = { fit: () => {}, zoom: (_: number) => {}, focus: () => {}, scale: 1, toScreen: (_x: number, _y: number): Pt => ({ x: 0, y: 0 }) };

let checker: CanvasPattern | null = null;
function checkerOf(x: CanvasRenderingContext2D) {
  if (!checker) {
    const c = document.createElement('canvas');
    c.width = c.height = 16;
    const g = c.getContext('2d')!;
    g.fillStyle = '#2b2f38'; g.fillRect(0, 0, 16, 16);
    g.fillStyle = '#24272f'; g.fillRect(0, 0, 8, 8); g.fillRect(8, 8, 8, 8);
    checker = x.createPattern(c, 'repeat')!;
  }
  return checker;
}
/** Contour d'une sélection, en segments le long des pixels. */
function outline(m: Uint8Array, w: number, h: number): Path2D {
  const p = new Path2D(), at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x] > 0;
  for (let y = 0; y <= h; y++) for (let x = 0; x < w; x++) if (at(x, y) !== at(x, y - 1)) { const s = x, v = at(x, y); while (x < w && at(x, y) !== at(x, y - 1) && at(x, y) === v) x++; p.moveTo(s, y); p.lineTo(x, y); x--; }
  for (let x = 0; x <= w; x++) for (let y = 0; y < h; y++) if (at(x, y) !== at(x - 1, y)) { const s = y, v = at(x, y); while (y < h && at(x, y) !== at(x - 1, y) && at(x, y) === v) y++; p.moveTo(x, s); p.lineTo(x, y); y--; }
  return p;
}

export function View2D({ main }: { main: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const mainRef = useRef(main);
  mainRef.current = main;

  useEffect(() => {
    const el = ref.current!, x = el.getContext('2d')!;
    let v: View = { k: 20, x: 0, y: 0, rot: 0 }, W = 0, H = 0, raf = 0, need = true, lastKey = '', ants: { m: Uint8Array; p: Path2D } | null = null;
    const region = () => (engine.tex ? engine.region(engine.tex) : { x: 0, y: 0, w: 16, h: 16 });
    const fit = () => { const r = region(), pad = mainRef.current ? 64 : 12; v = { k: Math.max(0.05, Math.min((W - pad) / r.w, (H - pad) / r.h)), x: W / 2, y: H / 2, rot: 0 }; need = true; };
    // (x, y) de la vue = position à l'écran du centre de la zone éditée.
    const toTex = (sx: number, sy: number): Pt => { const r = region(), dx = (sx - v.x) / v.k, dy = (sy - v.y) / v.k, c = Math.cos(-v.rot), s = Math.sin(-v.rot); return { x: dx * c - dy * s + r.x + r.w / 2, y: dx * s + dy * c + r.y + r.h / 2 }; };
    const toScreen = (tx: number, ty: number): Pt => { const r = region(), dx = (tx - r.x - r.w / 2) * v.k, dy = (ty - r.y - r.h / 2) * v.k, c = Math.cos(v.rot), s = Math.sin(v.rot); return { x: v.x + dx * c - dy * s, y: v.y + dx * s + dy * c }; };
    const zoomAt = (sx: number, sy: number, f: number, rot = 0) => {
      const k = Math.min(400, Math.max(0.05, v.k * f)), g = k / v.k, dx = (v.x - sx) * g, dy = (v.y - sy) * g, c = Math.cos(rot), s = Math.sin(rot);
      v = { k, x: sx + dx * c - dy * s, y: sy + dx * s + dy * c, rot: v.rot + rot };
      need = true;
      view2d.scale = k;
      if (mainRef.current) window.dispatchEvent(new Event('nxts-zoom'));
    };
    const focus = () => {
      const f = app().activeFace, q = f != null ? engine.model.quads[f] : null;
      if (!q || q.tex !== engine.tex) return;
      const r = region(), a = tools.faceRect(q);
      if (a.w >= r.w && a.h >= r.h) { fit(); return; }
      const k = Math.min((W - 64) / a.w, (H - 64) / a.h);
      v = { k, rot: 0, x: W / 2 - (a.x + a.w / 2 - r.x - r.w / 2) * k, y: H / 2 - (a.y + a.h / 2 - r.y - r.h / 2) * k };
      need = true;
    };
    const api = { fit, zoom: (f: number) => zoomAt(W / 2, H / 2, f), focus, toScreen };
    const publish = () => { if (mainRef.current) { Object.assign(view2d, api); view2d.scale = v.k; } };
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2);
      if (!r.width) return;
      W = r.width; H = r.height;
      el.width = Math.round(W * d); el.height = Math.round(H * d);
      publish();
      fit();
    });
    ro.observe(el);

    // --- Édition des UV : la zone lue par la face choisie se déplace et s'étire sur la texture ---
    const uvMode = () => !!engine.me && app().mode3d === 'model' && mainRef.current;
    const uvRect = () => { const el = modeler.primary(), d = engine.me?.face, i = engine.tex && engine.frameInfo(engine.tex); return el && d && el.faces[d] && i && app().activeFace != null ? { uv: faceUV(el, d), fw: i.fw, fh: i.fh, oy: i.index * i.fh } : null; };
    const uvGrips = () => { const r = uvRect(); return r ? ([[0, 1], [2, 1], [2, 3], [0, 3]] as const).map(([a, b]) => ({ a, b, p: toScreen((r.uv[a] / 16) * r.fw, (r.uv[b] / 16) * r.fh + r.oy) })) : []; };
    let uvDrag: { a: number | null; b: number | null; uv: number[]; p: Pt; moved: boolean } | null = null;
    const startUV = (sx: number, sy: number, touch: boolean): boolean => {
      const r = uvRect(), g = uvGrips().find((k) => Math.hypot(k.p.x - sx, k.p.y - sy) < (touch ? 24 : 12)), p = toTex(sx, sy);
      const inR = (uv: number[]) => { const u = (p.x / r!.fw) * 16, w = ((p.y - r!.oy) / r!.fh) * 16; return u >= Math.min(uv[0], uv[2]) && u <= Math.max(uv[0], uv[2]) && w >= Math.min(uv[1], uv[3]) && w <= Math.max(uv[1], uv[3]); };
      if (r && (g || inR(r.uv))) { uvDrag = { a: g ? g.a : null, b: g ? g.b : null, uv: [...r.uv], p, moved: false }; return true; }
      return false;
    };
    const dragUV = (p: Pt) => {
      const r = uvRect(), o = uvDrag!;
      if (!r) return;
      // Calé sur les pixels entiers de la texture.
      const snap = (v: number, n: number) => (Math.round((v * n) / 16) * 16) / n, du = ((p.x - o.p.x) / r.fw) * 16, dv = ((p.y - o.p.y) / r.fh) * 16, uv = [...o.uv], cl = (v: number, a = 0, b = 16) => Math.min(b, Math.max(a, v));
      if (o.a == null) for (const [i, d, n] of [[0, du, r.fw], [1, dv, r.fh]] as const) { const lo = Math.min(uv[i], uv[i + 2]), hi = Math.max(uv[i], uv[i + 2]), k = cl(snap(lo + d, n) - lo, -lo, 16 - hi); uv[i] += k; uv[i + 2] += k; } else { uv[o.a] = cl(snap(uv[o.a] + du, r.fw)); uv[o.b!] = cl(snap(uv[o.b!] + dv, r.fh)); if (uv[0] === uv[2] || uv[1] === uv[3]) return; }
      const i = engine.me!.sel[engine.me!.sel.length - 1], d = engine.me!.face as Dir, next = uv.map((k) => Math.round(k * 1e4) / 1e4) as [number, number, number, number];
      o.moved = true;
      modeler.preview((m) => { const el = m.elements![i]; el.faces[d] = { ...el.faces[d]!, uv: next }; });
    };

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const s = app();
      if (engine.sel || engine.float || s.playing) need = true;
      if (!need || !W) return;
      need = false;
      const d = el.width / W;
      x.setTransform(d, 0, 0, d, 0, 0);
      x.fillStyle = s.bg;
      x.fillRect(0, 0, W, H);
      const path = engine.tex, b = path && engine.display(path);
      if (!b || !path) return;
      const r = region(), key = `${path}|${r.w}x${r.h}`;
      if (key !== lastKey) { lastKey = key; fit(); }
      if (mainRef.current && view2d.scale !== v.k) { view2d.scale = v.k; window.dispatchEvent(new Event('nxts-zoom')); }
      const info = engine.frameInfo(path), tint = engine.tintOf(path), src = tint ? tintedCanvas(b, tint) : bufCanvas(b);
      const place = () => { x.setTransform(d, 0, 0, d, 0, 0); x.translate(v.x, v.y); x.rotate(v.rot); x.scale(v.k, v.k); x.translate(-r.w / 2, -r.h / 2); };
      place();
      x.save();
      x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = 24 * d; x.fillStyle = '#24272f'; x.fillRect(0, 0, r.w, r.h);
      x.restore();
      x.save();
      x.beginPath(); x.rect(0, 0, r.w, r.h); x.clip();
      x.scale(1 / v.k, 1 / v.k); x.fillStyle = checkerOf(x); x.fillRect(0, 0, r.w * v.k, r.h * v.k);
      x.restore();
      x.imageSmoothingEnabled = v.k < 1;
      if (s.tile) { x.globalAlpha = 0.55; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) if (i || j) x.drawImage(src, r.x, r.y, r.w, r.h, i * r.w, j * r.h, r.w, r.h); x.globalAlpha = 1; }
      x.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
      if (s.playing && info?.mix) { x.globalAlpha = info.mix; x.drawImage(src, 0, info.next * info.fh, info.fw, info.fh, 0, 0, r.w, r.h); x.globalAlpha = 1; }
      const px = 1 / v.k, full = mainRef.current;
      x.lineWidth = px;
      if (s.grid && v.k >= 6 && full) {
        x.beginPath();
        for (let i = 1; i < r.w; i++) { x.moveTo(i, 0); x.lineTo(i, r.h); }
        for (let j = 1; j < r.h; j++) { x.moveTo(0, j); x.lineTo(r.w, j); }
        x.strokeStyle = 'rgba(0,0,0,.28)'; x.stroke();
      }
      if (s.edges && engine.model.kind !== 'flat') {
        const o = new Path2D(), f = info, seen = new Set<string>();
        if (f) for (const q of engine.model.quads) { const k = q.uv.join(); if (q.tex !== path || seen.has(k)) continue; seen.add(k); const a = Math.min(q.uv[0], q.uv[2]) * f.fw, c = Math.min(q.uv[1], q.uv[3]) * f.fh, oy = s.fullStrip ? f.index * f.fh : 0; o.rect(a, c + oy, Math.abs(q.uv[2] - q.uv[0]) * f.fw, Math.abs(q.uv[3] - q.uv[1]) * f.fh); }
        x.strokeStyle = '#ffffffcc'; x.lineWidth = 1.5 * px; x.stroke(o);
      }
      if (s.guide.on) {
        const g = s.guide, o = new Path2D();
        for (let i = 0; i <= r.w; i += g.size) { o.moveTo(i, 0); o.lineTo(i, r.h); }
        for (let j = 0; j <= r.h; j += g.size) { o.moveTo(0, j); o.lineTo(r.w, j); }
        x.globalAlpha = g.opacity; x.strokeStyle = g.color; x.lineWidth = g.width * px; x.stroke(o); x.globalAlpha = 1;
      }
      if (s.fullStrip && info && info.count > 1) { x.beginPath(); for (let i = 1; i < info.count; i++) { x.moveTo(0, i * info.fh); x.lineTo(r.w, i * info.fh); } x.strokeStyle = '#38bdf8'; x.lineWidth = 2 * px; x.stroke(); }
      x.translate(-r.x, -r.y);
      const face = s.activeFace != null ? engine.model.quads[s.activeFace] : null;
      if (uvMode() && engine.me) {
        // Les autres faces du même élément restent visibles en pâle.
        const last = engine.me.sel[engine.me.sel.length - 1];
        x.lineWidth = px; x.strokeStyle = 'rgba(255,255,255,.55)';
        for (const q of engine.model.quads) if (q.el === last && q.tex === path && q !== face) { const a = tools.faceRect(q); x.strokeRect(a.x, a.y, a.w, a.h); }
        const c = uvGrips();
        if (c.length) {
          x.save(); x.setTransform(d, 0, 0, d, 0, 0);
          x.beginPath(); c.forEach((k, i) => (i ? x.lineTo(k.p.x, k.p.y) : x.moveTo(k.p.x, k.p.y))); x.closePath(); x.fillStyle = 'rgba(56,189,248,.18)'; x.fill(); x.strokeStyle = '#38bdf8'; x.lineWidth = 2; x.stroke();
          c.forEach((k, i) => { x.beginPath(); x.arc(k.p.x, k.p.y, 6, 0, 7); x.fillStyle = i ? '#fff' : '#38bdf8'; x.fill(); x.strokeStyle = '#1d1f22'; x.lineWidth = 1.5; x.stroke(); });
          x.restore();
        }
        return;
      }
      if (face?.tex === path && full) {
        const a = tools.faceRect(face);
        if (a.w < r.w || a.h < r.h) { x.strokeStyle = '#38bdf8'; x.lineWidth = 2 * px; x.strokeRect(a.x, a.y, a.w, a.h); }
      }
      if ((s.symX || s.symY) && full) {
        x.strokeStyle = '#7dd3fc'; x.lineWidth = 1.5 * px; x.setLineDash([6 * px, 4 * px]); x.beginPath();
        if (s.symX) { x.moveTo(r.x + r.w / 2, r.y - r.h); x.lineTo(r.x + r.w / 2, r.y + 2 * r.h); }
        if (s.symY) { x.moveTo(r.x - r.w, r.y + r.h / 2); x.lineTo(r.x + 2 * r.w, r.y + r.h / 2); }
        x.stroke(); x.setLineDash([]);
      }
      const march = (p: Path2D) => { x.lineWidth = 1.5 * px; x.strokeStyle = '#000'; x.setLineDash([]); x.stroke(p); x.strokeStyle = '#fff'; x.setLineDash([5 * px, 5 * px]); x.lineDashOffset = (-now / 60) * px; x.stroke(p); x.setLineDash([]); };
      if (engine.sel?.path === path && !engine.float) { if (ants?.m !== engine.sel.mask) ants = { m: engine.sel.mask, p: outline(engine.sel.mask, b.w, b.h) }; march(ants.p); }
      const pv = tools.preview;
      if (pv) {
        const [p, q] = [pv.pts[0], pv.pts[pv.pts.length - 1]], o = new Path2D();
        if (pv.kind === 'rect') { const a = Math.floor(Math.min(p.x, q.x)), c = Math.floor(Math.min(p.y, q.y)); o.rect(a, c, Math.ceil(Math.max(p.x, q.x)) - a, Math.ceil(Math.max(p.y, q.y)) - c); }
        else pv.pts.forEach((k, i) => (i ? o.lineTo(k.x, k.y) : o.moveTo(k.x, k.y)));
        march(o);
      }
      if (engine.float?.path === path && full) {
        const c = floatCorners(engine.float.f).map(([a, e]) => toScreen(a, e));
        x.setTransform(d, 0, 0, d, 0, 0);
        x.strokeStyle = '#38bdf8'; x.lineWidth = 1.5;
        x.beginPath(); c.forEach((p, i) => (i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y))); x.closePath(); x.stroke();
        for (const h of handles()) { x.beginPath(); x.arc(h.p.x, h.p.y, h.id === 'rot' ? 7 : 6, 0, 7); x.fillStyle = h.id === 'rot' ? '#38bdf8' : '#fff'; x.fill(); x.strokeStyle = '#1d1f22'; x.stroke(); }
        return;
      }
      const hv = tools.hover;
      if (hv && full && s.cursor && isStroke(s.tool)) {
        const br = curBrush(s), R = br.size / 2;
        x.lineWidth = px;
        for (const col of ['rgba(0,0,0,.8)', 'rgba(255,255,255,.9)']) {
          x.strokeStyle = col; x.beginPath();
          const off = col.startsWith('rgba(0') ? px : 0;
          if (br.kind === 'pixel' && (br.square || br.size < 2)) { const cx = br.size % 2 ? Math.floor(hv.x) + 0.5 : Math.round(hv.x), cy = br.size % 2 ? Math.floor(hv.y) + 0.5 : Math.round(hv.y); x.rect(cx - R - off, cy - R - off, br.size + 2 * off, br.size + 2 * off); } else x.arc(hv.x, hv.y, R + off, 0, 7);
          x.stroke();
        }
      }
    };
    const handles = (): { id: string; p: Pt }[] => {
      const f = engine.float;
      if (!f) return [];
      const c = floatCorners(f.f).map(([a, e]) => toScreen(a, e)), mid = (a: Pt, e: Pt) => ({ x: (a.x + e.x) / 2, y: (a.y + e.y) / 2 });
      const top = mid(c[0], c[1]), ctr = toScreen(f.f.cx, f.f.cy), L = Math.hypot(top.x - ctr.x, top.y - ctr.y) || 1;
      return [...c.map((p, i) => ({ id: `c${i}`, p })), { id: 'r', p: mid(c[1], c[2]) }, { id: 'l', p: mid(c[3], c[0]) }, { id: 't', p: top }, { id: 'b', p: mid(c[2], c[3]) }, { id: 'rot', p: { x: top.x + ((top.x - ctr.x) / L) * 28, y: top.y + ((top.y - ctr.y) / L) * 28 } }];
    };
    let drag: { id: string; f: { cx: number; cy: number; sx: number; sy: number; rot: number }; p: Pt } | null = null, zooming: { y: number; x0: number; y0: number } | null = null;
    const dragFloat = (p: Pt, shift: boolean) => {
      const g = engine.float!, { f, id } = drag!, P = g.f.piece;
      if (id === 'move') { tools.setFloat({ cx: f.cx + Math.round(p.x - drag!.p.x), cy: f.cy + Math.round(p.y - drag!.p.y) }); return; }
      const c = Math.cos(-f.rot), s = Math.sin(-f.rot), dx = p.x - f.cx, dy = p.y - f.cy;
      if (id === 'rot') { let a = Math.atan2(dy, dx) + Math.PI / 2; if (shift) a = (Math.round(a / (Math.PI / 12)) * Math.PI) / 12; tools.setFloat({ rot: a }); return; }
      // Le côté opposé reste fixe ; la taille s'aligne sur des pixels entiers.
      const u = dx * c - dy * s, w = dx * s + dy * c, hw = (P.w * f.sx) / 2, hh = (P.h * f.sy) / 2;
      const ex = id === 'r' || id === 'c1' || id === 'c2' ? 1 : id === 'l' || id === 'c0' || id === 'c3' ? -1 : 0, ey = id === 'b' || id === 'c2' || id === 'c3' ? 1 : id === 't' || id === 'c0' || id === 'c1' ? -1 : 0;
      let nw = ex ? Math.round(u * ex + hw) || 1 : hw * 2, nh = ey ? Math.round(w * ey + hh) || 1 : hh * 2;
      if (shift && ex && ey) { const k = Math.max(nw / (P.w * f.sx), nh / (P.h * f.sy)); nw = P.w * f.sx * k; nh = P.h * f.sy * k; }
      const ox = (ex * (nw - hw * 2)) / 2, oy = (ey * (nh - hh * 2)) / 2, C = Math.cos(f.rot), S = Math.sin(f.rot);
      tools.setFloat({ sx: nw / P.w, sy: nh / P.h, cx: f.cx + ox * C - oy * S, cy: f.cy + ox * S + oy * C });
    };
    /** Toucher une autre zone du même élément choisit sa face. */
    const uvPick = (p: Pt) => { const me = engine.me!, last = me.sel[me.sel.length - 1], q = engine.model.quads.find((k) => { const a = tools.faceRect(k); return k.el === last && k.tex === engine.tex && p.x >= a.x && p.x <= a.x + a.w && p.y >= a.y && p.y <= a.y + a.h; }); if (q?.dir) modeler.setFace(q.dir); };
    const unbind = bindGestures(el, {
      start(sx, sy, i, e) {
        if (!mainRef.current || !engine.tex) return false;
        const t = app().tool, p = toTex(sx, sy);
        if (t === 'hand' || spaceDown) return false;
        if (uvMode()) { const ok = startUV(sx, sy, e.pointerType === 'touch'); if (!ok) uvPick(p); return ok; }
        if (t === 'zoom') { zooming = { y: sy, x0: sx, y0: sy }; return true; }
        if (t === 'transform') {
          if (!engine.float) tools.beginTransform();
          const g = engine.float;
          if (!g) return true;
          const h = handles().find((k) => Math.hypot(k.p.x - sx, k.p.y - sy) < (e.pointerType === 'touch' ? 24 : 12));
          drag = { id: h?.id ?? 'move', f: { cx: g.f.cx, cy: g.f.cy, sx: g.f.sx, sy: g.f.sy, rot: g.f.rot }, p };
          return true;
        }
        tools.hover = p;
        tools.down(engine.tex, p, i);
        need = true;
        return true;
      },
      draw(sx, sy, i) {
        need = true;
        const p = toTex(sx, sy);
        if (zooming) { zoomAt(zooming.x0, zooming.y0, Math.exp((zooming.y - sy) / 120)); zooming.y = sy; return; }
        if (uvDrag) { dragUV(p); return; }
        if (drag) { dragFloat(p, i.shift); return; }
        tools.hover = i.type === 'touch' ? null : p;
        tools.move(p, i);
      },
      end() { need = true; if (uvDrag) { const { moved } = uvDrag; uvDrag = null; if (moved) modeler.commit('UV'); return; } if (zooming && zooming.y === zooming.y0) zoomAt(zooming.x0, zooming.y0, 1.5); zooming = null; if (drag) drag = null; else tools.up(); need = true; },
      cancel() { if (uvDrag) { uvDrag = null; modeler.cancel(); need = true; return; } zooming = drag = null; tools.cancel(); need = true; },
      pan(dx, dy) { v = { ...v, x: v.x + dx, y: v.y + dy }; need = true; },
      pinch(cx, cy, dx, dy, k, rot) { v = { ...v, x: v.x + dx, y: v.y + dy }; zoomAt(cx, cy, k, rot); },
      hover(sx, sy, inside) { tools.hover = inside ? toTex(sx, sy) : null; need = true; },
      pick(sx, sy) { if (!engine.tex || uvMode()) return false; tools.pickAt(engine.tex, toTex(sx, sy)); return true; },
      fit: () => fit(),
    });
    let spaceDown = false;
    const key = (e: KeyboardEvent) => { if (e.code === 'Space' && !(e.target as HTMLElement).closest?.('input,textarea,select,button')) { spaceDown = e.type === 'keydown'; el.style.cursor = spaceDown ? 'grab' : ''; } };
    addEventListener('keydown', key);
    addEventListener('keyup', key);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.shiftKey || (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY))) { v = { ...v, x: v.x - e.deltaX - (e.shiftKey ? e.deltaY : 0) }; need = true; } else zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    const off = engine.onPixels((p) => { if (p === engine.tex) need = true; });
    const unsub = useApp.subscribe(() => { need = true; publish(); });
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); unbind(); off(); unsub(); el.removeEventListener('wheel', wheel); removeEventListener('keydown', key); removeEventListener('keyup', key); };
  }, []);
  return <canvas ref={ref} className="viewport" data-testid="view2d" aria-label="Canevas 2D" onDoubleClick={() => { if (!main) setApp({ view: '2d' }); }} />;
}
