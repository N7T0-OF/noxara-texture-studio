import { app, setApp } from '../state/store';
import type { Info } from '../state/tools';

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
  tap2?(): void;
  tap3?(): void;
}
/**
 * Pointer Events pour souris, doigt et stylet. Dès qu'un stylet est détecté, le doigt ne dessine
 * plus (réglage « auto ») : c'est ce qui rejette la paume posée sur l'écran.
 */
export function bindGestures(el: HTMLElement, h: GestureHandlers): () => void {
  const pts = new Map<number, { x: number; y: number; t: number; x0: number; y0: number }>();
  let mode: 'none' | 'draw' | 'pan' | 'multi' = 'none', main = -1, lastTouch: { cx: number; cy: number; d: number; a: number } | null = null, maxTouches = 0, moved = false, t0 = 0;
  const pos = (e: { clientX: number; clientY: number }) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const info = (e: PointerEvent): Info => ({ pressure: e.pressure, shift: e.shiftKey, alt: e.altKey, type: e.pointerType });
  const touchInfo = () => { const [a, b] = [...pts.values()]; return { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y), a: Math.atan2(b.y - a.y, b.x - a.x) }; };

  const down = (e: PointerEvent) => {
    if (e.pointerType === 'pen' && !app().penSeen) setApp({ penSeen: true });
    const p = pos(e);
    try { el.setPointerCapture(e.pointerId); } catch { /* pointeur déjà relâché */ }
    if (mode === 'draw' && e.pointerType !== 'touch') return;
    if (e.pointerType === 'touch') {
      // Une paume posée pendant un trait au stylet est ignorée.
      if (mode === 'draw' && !pts.has(main)) return;
      if (!pts.size) { maxTouches = 0; moved = false; t0 = e.timeStamp; }
      pts.set(e.pointerId, { ...p, t: e.timeStamp, x0: p.x, y0: p.y });
      maxTouches = Math.max(maxTouches, pts.size);
      if (pts.size >= 2) {
        if (mode === 'draw') h.cancel();
        mode = 'multi';
        lastTouch = touchInfo();
        return;
      }
    }
    main = e.pointerId;
    const s = app(), finger = e.pointerType === 'touch' && (s.fingerDraws === 'never' || (s.fingerDraws === 'auto' && s.penSeen));
    const nav = finger || e.button === 1 || e.button === 2;
    if (!nav && h.start(p.x, p.y, info(e), e)) mode = 'draw';
    else { mode = 'pan'; pts.set(e.pointerId, { ...p, t: e.timeStamp, x0: p.x, y0: p.y }); }
  };
  const move = (e: PointerEvent) => {
    const p = pos(e);
    if (e.pointerType !== 'touch') h.hover?.(p.x, p.y, true);
    if (mode === 'draw' && e.pointerId === main) {
      // Les événements regroupés gardent toute la finesse d'un stylet à 120-240 Hz.
      const list = e.getCoalescedEvents?.() ?? [];
      for (const c of list.length ? list : [e]) { const q = pos(c); h.draw(q.x, q.y, info(c)); }
      const o = pts.get(e.pointerId);
      if (o) Object.assign(o, p);
      return;
    }
    const o = pts.get(e.pointerId);
    if (!o) return;
    const dx = p.x - o.x, dy = p.y - o.y;
    if (Math.hypot(p.x - o.x0, p.y - o.y0) > 8) moved = true;
    o.x = p.x; o.y = p.y;
    if (mode === 'pan') h.pan(dx, dy, e);
    else if (mode === 'multi' && pts.size >= 2 && lastTouch) {
      const n = touchInfo();
      let r = n.a - lastTouch.a;
      if (r > Math.PI) r -= 2 * Math.PI; else if (r < -Math.PI) r += 2 * Math.PI;
      if (moved) h.pinch(n.cx, n.cy, n.cx - lastTouch.cx, n.cy - lastTouch.cy, lastTouch.d ? n.d / lastTouch.d : 1, r);
      lastTouch = n;
    }
  };
  const up = (e: PointerEvent) => {
    const was = pts.delete(e.pointerId);
    if (mode === 'draw' && e.pointerId === main) { if (e.type === 'pointercancel') h.cancel(); else h.end(); mode = 'none'; main = -1; return; }
    if (mode === 'pan' && e.pointerId === main) { mode = 'none'; main = -1; }
    if (mode === 'multi' && was) {
      if (pts.size >= 2) lastTouch = touchInfo();
      else if (!pts.size) {
        mode = 'none';
        if (!moved && e.timeStamp - t0 < 350) { if (maxTouches === 2) h.tap2?.(); else if (maxTouches === 3) h.tap3?.(); }
      }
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
    el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
    el.removeEventListener('pointerleave', leave); el.removeEventListener('contextmenu', menu); el.removeEventListener('gesturestart', block); el.removeEventListener('touchstart', block);
  };
}
