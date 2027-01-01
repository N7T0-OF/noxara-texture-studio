import { engine } from '../state/engine';
import { app, setApp } from '../state/store';
import { tools, type Info } from '../state/tools';

export interface GestureHandlers {
  /** Renvoie vrai si le geste dessine ; sinon il déplace la vue. */
  start(x: number, y: number, i: Info, e: PointerEvent): boolean;
  draw(x: number, y: number, i: Info): void;
  end(): void;
  cancel(): void;
  /** Déplacement de la vue à un pointeur (souris, main, doigt quand le stylet dessine). */
  pan(dx: number, dy: number, e: PointerEvent): void;
  /** Deux doigts : translation, zoom autour du centre et rotation. */
  pinch(cx: number, cy: number, dx: number, dy: number, scale: number, rot: number): void;
  hover?(x: number, y: number, inside: boolean): void;
  /** Doigt maintenu : prélève la couleur. Faux si rien à prélever ici. */
  pick(x: number, y: number): boolean;
  fit(): void;
}
/** Le doigt dessine-t-il ? En automatique, seulement tant qu'aucun stylet n'a servi. */
export const fingerPaints = (s = app()) => s.fingerDraws === 'always' || (s.fingerDraws === 'auto' && !s.penSeen);

/**
 * Pointer Events pour souris, doigt et stylet, avec les gestes de Procreate : deux doigts annulent,
 * trois rétablissent, trois doigts glissés ouvrent le presse-papiers, trois doigts frottés vident le
 * calque, quatre masquent l'interface, un doigt maintenu prélève une couleur.
 */
export function bindGestures(el: HTMLElement, h: GestureHandlers): () => void {
  const pts = new Map<number, { x: number; y: number; t: number; x0: number; y0: number }>();
  let mode: 'none' | 'draw' | 'pan' | 'multi' | 'pick' = 'none', main = -1, lastTouch: { cx: number; cy: number; d: number; a: number } | null = null, maxTouches = 0, moved = false, t0 = 0;
  let hold = 0, repeated = false, zoomed = 1, path = { x0: 0, y0: 0, x: 0, y: 0, peak: 0, dir: 0, turns: 0 };
  const stopHold = () => { clearTimeout(hold); clearInterval(hold); hold = 0; };
  const pos = (e: { clientX: number; clientY: number }) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const info = (e: PointerEvent): Info => ({ pressure: e.pressure, shift: e.shiftKey, alt: e.altKey, type: e.pointerType });
  const touchInfo = () => { const [a, b] = [...pts.values()]; return { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y), a: Math.atan2(b.y - a.y, b.x - a.x) }; };
  const center = () => { let x = 0, y = 0; for (const p of pts.values()) { x += p.x; y += p.y; } return { x: x / pts.size, y: y / pts.size }; };

  const down = (e: PointerEvent) => {
    if (e.pointerType === 'pen' && !app().penSeen) setApp({ penSeen: true });
    if (app().touchMenu) setApp({ touchMenu: null });
    const p = pos(e), g = app().gestures;
    try { el.setPointerCapture(e.pointerId); } catch { /* pointeur déjà relâché */ }
    if (mode === 'draw' && e.pointerType !== 'touch') return;
    if (e.pointerType === 'touch') {
      // Une paume posée pendant un trait au stylet est ignorée.
      if (mode === 'draw' && !pts.has(main)) return;
      if (!pts.size) { maxTouches = 0; moved = false; t0 = e.timeStamp; }
      pts.set(e.pointerId, { ...p, t: e.timeStamp, x0: p.x, y0: p.y });
      maxTouches = Math.max(maxTouches, pts.size);
      if (pts.size >= 2) {
        stopHold();
        if (mode === 'draw') h.cancel();
        mode = 'multi';
        repeated = false; zoomed = 1;
        lastTouch = touchInfo();
        const c = center();
        path = { x0: c.x, y0: c.y, x: c.x, y: c.y, peak: c.x, dir: 0, turns: 0 };
        // Deux doigts maintenus : annulations en série.
        if (pts.size === 2 && g.undo) hold = setTimeout(() => { if (moved || mode !== 'multi' || pts.size !== 2) return; repeated = true; engine.undo(); hold = setInterval(() => engine.undo(), 220) as unknown as number; }, 600) as unknown as number;
        return;
      }
    }
    main = e.pointerId;
    const nav = (e.pointerType === 'touch' && !fingerPaints()) || e.button === 1 || e.button === 2;
    if (!nav && h.start(p.x, p.y, info(e), e)) mode = 'draw';
    else { mode = 'pan'; pts.set(e.pointerId, { ...p, t: e.timeStamp, x0: p.x, y0: p.y }); }
    if (e.pointerType === 'touch' && g.pick) hold = setTimeout(() => {
      const o = pts.get(e.pointerId);
      if (!o || moved || Math.hypot(o.x - o.x0, o.y - o.y0) > 6 || (mode !== 'draw' && mode !== 'pan')) return;
      const was = mode;
      if (was === 'draw') h.cancel();
      mode = 'pick';
      if (!h.pick(o.x, o.y)) mode = was === 'draw' ? 'none' : was;
    }, 480) as unknown as number;
  };
  const move = (e: PointerEvent) => {
    const p = pos(e);
    if (e.pointerType !== 'touch') h.hover?.(p.x, p.y, true);
    const o = pts.get(e.pointerId);
    if (mode === 'pick') { if (e.pointerId === main) h.pick(p.x, p.y); return; }
    if (mode === 'draw' && e.pointerId === main) {
      // Les événements regroupés gardent toute la finesse d'un stylet à 120-240 Hz.
      const list = e.getCoalescedEvents?.() ?? [];
      for (const c of list.length ? list : [e]) { const q = pos(c); h.draw(q.x, q.y, info(c)); }
      if (o) { Object.assign(o, p); if (Math.hypot(p.x - o.x0, p.y - o.y0) > 6) { moved = true; stopHold(); } }
      return;
    }
    if (!o) return;
    const dx = p.x - o.x, dy = p.y - o.y;
    if (!moved && Math.hypot(p.x - o.x0, p.y - o.y0) > 9) { moved = true; stopHold(); }
    o.x = p.x; o.y = p.y;
    if (mode === 'pan') h.pan(dx, dy, e);
    else if (mode === 'multi' && maxTouches >= 3) {
      const c = center(), s = path, v = c.x - s.peak;
      // Un aller-retour horizontal compte comme un frottement dès 18 px.
      if (Math.abs(v) > 18) { const d = Math.sign(v); if (s.dir && d !== s.dir) s.turns++; s.dir = d; s.peak = c.x; } else if (s.dir && Math.sign(v) === s.dir) s.peak = c.x;
      s.x = c.x; s.y = c.y;
    } else if (mode === 'multi' && pts.size >= 2 && lastTouch) {
      const n = touchInfo();
      let r = n.a - lastTouch.a;
      if (r > Math.PI) r -= 2 * Math.PI; else if (r < -Math.PI) r += 2 * Math.PI;
      const k = lastTouch.d ? n.d / lastTouch.d : 1;
      if (moved) { zoomed *= k; h.pinch(n.cx, n.cy, n.cx - lastTouch.cx, n.cy - lastTouch.cy, k, r); }
      lastTouch = n;
    }
  };
  const finishMulti = (e: PointerEvent) => {
    const g = app().gestures, dt = e.timeStamp - t0, quick = dt < 350;
    if (repeated || e.type === 'pointercancel') return;
    if (!moved && quick) {
      if (maxTouches === 2 && g.undo) engine.undo();
      else if (maxTouches === 3 && g.redo) engine.redo();
      else if (maxTouches === 4 && g.full) setApp({ hideUi: !app().hideUi });
    } else if (maxTouches === 2 && dt < 320 && zoomed < 0.72 && g.quick) h.fit();
    else if (maxTouches === 3 && moved) {
      const dy = path.y - path.y0;
      if (path.turns >= 2 && g.scrub) tools.clear('Calque vidé');
      else if (path.turns < 2 && dy > 45 && dy > Math.abs(path.x - path.x0) * 1.2 && g.menu) { const r = el.getBoundingClientRect(); setApp({ touchMenu: { x: r.left + path.x, y: r.top + path.y } }); }
    }
  };
  const up = (e: PointerEvent) => {
    stopHold();
    const was = pts.delete(e.pointerId);
    if (mode === 'pick' && e.pointerId === main) { mode = 'none'; main = -1; return; }
    if (mode === 'draw' && e.pointerId === main) { if (e.type === 'pointercancel') h.cancel(); else h.end(); mode = 'none'; main = -1; return; }
    if (mode === 'pan' && e.pointerId === main) { mode = 'none'; main = -1; }
    if (mode === 'multi' && was) {
      if (pts.size >= 2) lastTouch = touchInfo();
      else if (!pts.size) { mode = 'none'; finishMulti(e); }
    }
  };
  const leave = () => h.hover?.(0, 0, false);
  const menu = (e: Event) => e.preventDefault();
  // Safari iPad déclenche ses propres gestes de zoom : on les neutralise sur la zone de dessin.
  const block = (e: Event) => e.preventDefault();
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('pointerleave', leave);
  el.addEventListener('contextmenu', menu);
  el.addEventListener('gesturestart', block);
  el.addEventListener('touchstart', block, { passive: false });
  return () => {
    stopHold();
    el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
    el.removeEventListener('pointerleave', leave); el.removeEventListener('contextmenu', menu); el.removeEventListener('gesturestart', block); el.removeEventListener('touchstart', block);
  };
}
