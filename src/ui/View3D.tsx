import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { hexToRgb } from '../core/pixels';
import type { Quad, V3 } from '../core/model';
import { add, mul } from '../core/model';
import { pick } from '../core/surface';
import { engine } from '../state/engine';
import { app, setApp, toast, useApp } from '../state/store';
import { tools } from '../state/tools';
import { bindGestures } from './gestures';

// Minecraft multiplie ses ombres en espace gamma : sans conversion, les couleurs affichées sont exactes.
THREE.ColorManagement.enabled = false;

export type Preset = 'iso' | 'up' | 'down' | 'north' | 'south' | 'east' | 'west' | 'reset';
const ANGLES: Record<Exclude<Preset, 'reset'>, [number, number]> = { iso: [135, 35.264], up: [180, 90], down: [180, -90], north: [180, 0], south: [0, 0], east: [90, 0], west: [270, 0] };
export const view3d = {
  go: (_: Preset) => {}, turn: (_dx: number, _dy: number) => {}, zoom: (_: number) => {},
  /** Centre d'un quad à l'écran et texel visé : sert aux tests automatisés. */
  project: (_: V3): { x: number; y: number } => ({ x: 0, y: 0 }),
  face: (_: number) => {},
};
const RAD = Math.PI / 180;

export function View3D({ main }: { main: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const mainRef = useRef(main);
  mainRef.current = main;

  useEffect(() => {
    const host = ref.current!;
    let gl: THREE.WebGLRenderer;
    try { gl = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false }); } catch { host.textContent = 'WebGL n’est pas disponible dans ce navigateur : la vue 3D est désactivée, la 2D reste utilisable.'; return; }
    gl.outputColorSpace = THREE.LinearSRGBColorSpace;
    gl.setClearColor(0x1d1f22);
    const el = gl.domElement;
    el.className = 'viewport';
    el.dataset.testid = 'view3d';
    host.append(el);
    const scene = new THREE.Scene(), root = new THREE.Group(), persp = new THREE.PerspectiveCamera(30, 1, 1, 4000), orth = new THREE.OrthographicCamera(-1, 1, 1, -1, -2000, 4000);
    scene.add(root);
    const grid = new THREE.GridHelper(48, 3, 0x4a4e55, 0x33363b);
    scene.add(grid);
    const outline = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffb454, depthTest: false }));
    outline.renderOrder = 9999;
    scene.add(outline);

    let W = 1, H = 1, need = true, raf = 0, yaw = 135, pitch = 30, dist = 74, target = new THREE.Vector3(8, 8, 8), home = { yaw: 135, pitch: 30, dist: 74, target: target.clone() };
    let goal: { yaw: number; pitch: number } | null = null;
    const texs = new Map<string, { t: THREE.DataTexture; w: number; h: number; stale: boolean }>();
    const cam = () => (app().ortho ? orth : persp);
    const place = () => {
      const y = yaw * RAD, p = pitch * RAD, d = new THREE.Vector3(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p));
      const up = new THREE.Vector3(-Math.sin(y) * Math.sin(p), Math.cos(p), -Math.cos(y) * Math.sin(p));
      const hgt = dist * Math.tan(15 * RAD);
      orth.top = hgt; orth.bottom = -hgt; orth.left = (-hgt * W) / H; orth.right = (hgt * W) / H;
      persp.aspect = W / H;
      for (const c of [persp, orth]) { c.position.copy(target).addScaledVector(d, c === orth ? 400 : dist); c.up.copy(up); c.lookAt(target); c.updateProjectionMatrix(); c.updateMatrixWorld(); }
      need = true;
    };
    const pxPerUnit = () => H / (2 * dist * Math.tan(15 * RAD));
    const ray = (sx: number, sy: number): { o: V3; d: V3 } => {
      const r = new THREE.Raycaster();
      r.setFromCamera(new THREE.Vector2((sx / W) * 2 - 1, 1 - (sy / H) * 2), cam());
      return { o: r.ray.origin.toArray() as V3, d: r.ray.direction.toArray() as V3 };
    };
    const hit = (sx: number, sy: number) => { const r = ray(sx, sy); return pick(engine.model, r.o, r.d, engine.texInfo, engine.tex ?? undefined); };

    // --- Textures : image courante seulement, mélange inclus pour les animations interpolées ---
    const upload = (path: string) => {
      const b = engine.display(path), f = engine.frameInfo(path), e = texs.get(path);
      if (!b || !f || !e) return;
      if (e.w !== f.fw || e.h !== f.fh) { e.t.dispose(); e.t.image = { data: new Uint8Array(f.fw * f.fh * 4), width: f.fw, height: f.fh }; e.w = f.fw; e.h = f.fh; }
      const out = e.t.image.data as Uint8Array;
      for (let y = 0; y < f.fh; y++) { const s = ((f.index * f.fh + y) * b.w) * 4; out.set(b.data.subarray(s, s + f.fw * 4), y * f.fw * 4); }
      if (f.mix) { const o = f.next * f.fh * b.w * 4; if (b.w === f.fw) for (let i = 0; i < out.length; i++) out[i] += (b.data[o + i] - out[i]) * f.mix; }
      e.t.needsUpdate = true;
      e.stale = false;
      need = true;
    };
    const texture = (path: string) => {
      let e = texs.get(path);
      if (!e) {
        const t = new THREE.DataTexture(new Uint8Array(4), 1, 1, THREE.RGBAFormat);
        t.magFilter = THREE.NearestFilter;
        t.minFilter = THREE.NearestFilter;
        t.colorSpace = THREE.NoColorSpace;
        e = { t, w: 1, h: 1, stale: true };
        texs.set(path, e);
      }
      return e.t;
    };
    const rebuild = () => {
      const s = app();
      root.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
      root.clear();
      const used = new Set<string>(), tint = engine.tintHex(), tc = tint ? hexToRgb(tint).map((k) => k / 255) : [1, 1, 1];
      const groups: { tex: string; double: boolean; quads: Quad[] }[] = [];
      // L'ordre de déclaration est conservé : les overlays se dessinent par-dessus leur base.
      for (const q of engine.model.quads) { const g = groups[groups.length - 1]; if (g?.tex === q.tex && g.double === !!q.double) g.quads.push(q); else groups.push({ tex: q.tex, double: !!q.double, quads: [q] }); used.add(q.tex); }
      groups.forEach((g, gi) => {
        const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
        for (const q of g.quads) {
          const c = [q.o, add(q.o, q.eu), add(add(q.o, q.eu), q.ev), add(q.o, q.ev)], n = pos.length / 3;
          const e = 1e-5;
          const [u0, v0, u1, v1] = q.uv, su = Math.sign(u1 - u0) * e, sv = Math.sign(v1 - v0) * e;
          c.forEach((p) => pos.push(...p));
          uv.push(u0 + su, v0 + sv, u1 - su, v0 + sv, u1 - su, v1 - sv, u0 + su, v1 - sv);
          const k = s.shade ? q.shade : 1, t = q.tint >= 0 && s.tint && engine.model.kind === 'block' ? tc : [1, 1, 1];
          for (let i = 0; i < 4; i++) col.push(t[0] * k, t[1] * k, t[2] * k);
          // Sens des triangles selon la normale, quelles que soient les rotations d'UV.
          const cr = new THREE.Vector3(...q.eu).cross(new THREE.Vector3(...q.ev)).dot(new THREE.Vector3(...q.n));
          if (cr > 0) idx.push(n, n + 1, n + 2, n, n + 2, n + 3); else idx.push(n, n + 2, n + 1, n, n + 3, n + 2);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        geo.setIndex(idx);
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: texture(g.tex), vertexColors: true, transparent: true, alphaTest: 0.02, side: g.double ? THREE.DoubleSide : THREE.FrontSide }));
        // Interpolation « centroid » : sans elle, l'anticrénelage déborde sur les pixels voisins de l'atlas au bord des faces.
        m.material.onBeforeCompile = (sh) => { for (const k of ['vertexShader', 'fragmentShader'] as const) { const inc = k === 'vertexShader' ? 'uv_pars_vertex' : 'uv_pars_fragment'; sh[k] = sh[k].replace(`#include <${inc}>`, THREE.ShaderChunk[inc].replace('varying vec2 vMapUv', 'centroid varying vec2 vMapUv')); } };
        m.renderOrder = gi;
        root.add(m);
      });
      for (const [p, e] of texs) if (!used.has(p)) { e.t.dispose(); texs.delete(p); } else { e.stale = true; }
      frame();
    };
    /** Recentre la caméra sur un nouveau modèle sans bouger quand seul l'état change. */
    let shownKey = '';
    const frame = () => {
      const box = new THREE.Box3().setFromObject(root);
      if (box.isEmpty()) return;
      const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()).length(), k = engine.model.kind;
      grid.position.y = k === 'block' ? box.min.y - 0.02 : k === 'entity' ? -0.02 : box.min.y - 2;
      grid.position.x = grid.position.z = 8;
      const key = engine.res?.key ?? '';
      if (key === shownKey) { need = true; return; }
      shownKey = key;
      const chest = k === 'entity' && /chest/.test(engine.res!.id);
      home = { yaw: k === 'item' || k === 'flat' ? 20 : chest ? 35 : k === 'entity' ? 155 : 135, pitch: k === 'flat' ? 8 : k === 'item' ? 12 : k === 'entity' ? 14 : 30, dist: Math.max(30, size * (k === 'block' ? 2.65 : 2.5)) * Math.max(1, H / W), target: c };
      yaw = home.yaw; pitch = home.pitch; dist = home.dist; target = home.target.clone();
      goal = null;
      place();
    };
    const api = {
      go(p: Preset) { if (p === 'reset') { dist = home.dist; target = home.target.clone(); goal = { yaw: home.yaw, pitch: home.pitch }; } else goal = { yaw: ANGLES[p][0], pitch: ANGLES[p][1] }; if (goal) goal.yaw = yaw + ((((goal.yaw - yaw) % 360) + 540) % 360) - 180; need = true; },
      turn(dx: number, dy: number) { const b = goal ?? { yaw, pitch }; goal = { yaw: b.yaw + dx, pitch: Math.max(-90, Math.min(90, b.pitch + dy)) }; need = true; },
      zoom(f: number) { dist = Math.min(600, Math.max(6, dist / f)); place(); },
      project(p: V3) { const q = new THREE.Vector3(...p).project(cam()); return { x: ((q.x + 1) / 2) * W, y: ((1 - q.y) / 2) * H }; },
      face(i: number) { const q = engine.model.quads[i]; if (!q) return; const [nx, ny, nz] = q.n; goal = { yaw: Math.abs(ny) > 0.95 ? yaw : Math.atan2(nx, nz) / RAD, pitch: Math.asin(Math.max(-1, Math.min(1, ny))) / RAD }; goal.yaw = yaw + ((((goal.yaw - yaw) % 360) + 540) % 360) - 180; goal.pitch = Math.abs(ny) > 0.95 ? goal.pitch : Math.max(goal.pitch, 12); need = true; },
    };
    Object.assign(view3d, api);

    const ro = new ResizeObserver(() => { const r = host.getBoundingClientRect(); if (!r.width) return; W = r.width; H = r.height; gl.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); gl.setSize(W, H); place(); });
    ro.observe(host);

    let last = 0, tickAcc = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(100, now - last);
      last = now;
      if (app().playing) {
        tickAcc += dt / 50;
        if (tickAcc >= 1) { engine.tick += Math.floor(tickAcc); tickAcc %= 1; for (const [p, e] of texs) if (engine.anim(p)) e.stale = true; }
      }
      if (goal) {
        const k = 1 - Math.pow(0.001, dt / 260);
        yaw += (goal.yaw - yaw) * k; pitch += (goal.pitch - pitch) * k;
        if (Math.abs(goal.yaw - yaw) + Math.abs(goal.pitch - pitch) < 0.05) { yaw = goal.yaw; pitch = goal.pitch; goal = null; }
        place();
      }
      if (!host.offsetParent && host.getClientRects().length === 0) return;
      for (const [p, e] of texs) if (e.stale) upload(p);
      if (need) { need = false; gl.render(scene, cam()); }
    };
    raf = requestAnimationFrame(loop);

    const showFace = () => {
      const i = app().activeFace, q = i != null ? engine.model.quads[i] : null;
      outline.visible = !!q && mainRef.current;
      if (q) { const k = mul(q.n, 0.03), c = [q.o, add(q.o, q.eu), add(add(q.o, q.eu), q.ev), add(q.o, q.ev)].map((p) => new THREE.Vector3(...add(p, k))); outline.geometry.dispose(); outline.geometry = new THREE.BufferGeometry().setFromPoints(c); }
      need = true;
    };
    let job: 'stroke' | 'tool' | null = null, clickFace: number | null = null, lastAt = { x: 0, y: 0 }, plane: Quad | null = null;
    /** Prolonge le plan de la face touchée : sélection et dégradé continuent hors de ses bords. */
    const onPlane = (sx: number, sy: number, q: Quad) => {
      const r = ray(sx, sy), den = r.d[0] * q.n[0] + r.d[1] * q.n[1] + r.d[2] * q.n[2];
      if (Math.abs(den) < 1e-6) return null;
      const t = ((q.o[0] - r.o[0]) * q.n[0] + (q.o[1] - r.o[1]) * q.n[1] + (q.o[2] - r.o[2]) * q.n[2]) / den, p = add(r.o, mul(r.d, t)), d = [p[0] - q.o[0], p[1] - q.o[1], p[2] - q.o[2]];
      const s = (d[0] * q.eu[0] + d[1] * q.eu[1] + d[2] * q.eu[2]) / (q.eu[0] ** 2 + q.eu[1] ** 2 + q.eu[2] ** 2), v = (d[0] * q.ev[0] + d[1] * q.ev[1] + d[2] * q.ev[2]) / (q.ev[0] ** 2 + q.ev[1] ** 2 + q.ev[2] ** 2), i = engine.texInfo(q.tex)!;
      return { x: (q.uv[0] + (q.uv[2] - q.uv[0]) * s) * i.w, y: (q.uv[1] + (q.uv[3] - q.uv[1]) * v) * i.h + i.oy };
    };
    const unbind = bindGestures(host, {
      start(x, y, i) {
        clickFace = null;
        const s = app();
        if (!mainRef.current) return false;
        const h = hit(x, y);
        if (h) clickFace = engine.model.quads.indexOf(h.quad);
        if (!h || s.mode3d === 'orbit' || s.tool === 'hand' || s.tool === 'zoom') return false;
        if (s.tool === 'transform') { toast('La transformation se fait dans la vue 2D.'); setApp({ view: 'split' }); return false; }
        engine.setTex(h.quad.tex, clickFace);
        goal = null;
        if ((s.tool === 'brush' || s.tool === 'eraser') && !i.alt) { job = 'stroke'; lastAt = { x, y }; tools.strokeBegin3D(h, i, x, y); tools.stroke3D(x, y, i, ray, pxPerUnit(), true); } else { job = 'tool'; plane = h.quad; tools.down(h.quad.tex, { x: h.x, y: h.y }, i, tools.faceRect(h.quad)); }
        return true;
      },
      draw(x, y, i) {
        if (job === 'stroke') { if (x !== lastAt.x || y !== lastAt.y) { lastAt = { x, y }; tools.stroke3D(x, y, i, ray, pxPerUnit(), false); } } else if (plane) { const p = onPlane(x, y, plane); if (p) tools.move(p, i); }
      },
      end() { if (job === 'stroke') tools.strokeEnd3D(); else tools.up(); job = null; plane = null; },
      cancel() { tools.cancel(); job = null; plane = null; },
      pan(dx, dy, e) {
        goal = null;
        if (Math.abs(dx) + Math.abs(dy) > 0) clickFace = null;
        if (e.shiftKey || e.buttons === 4) { const k = 1 / pxPerUnit(), c = cam(), r = new THREE.Vector3(), u = new THREE.Vector3(); c.matrixWorld.extractBasis(r, u, new THREE.Vector3()); target.addScaledVector(r, -dx * k).addScaledVector(u, dy * k); } else if (app().tool === 'zoom' && e.buttons === 1) dist = Math.min(600, Math.max(6, dist * Math.exp(dy / 120)));
        else { yaw -= dx * 0.45; pitch = Math.max(-90, Math.min(90, pitch + dy * 0.45)); }
        place();
      },
      pinch(_cx, _cy, dx, dy, k) { goal = null; yaw -= dx * 0.45; pitch = Math.max(-90, Math.min(90, pitch + dy * 0.45)); dist = Math.min(600, Math.max(6, dist / k)); place(); },
      tap2: () => engine.undo(),
      tap3: () => engine.redo(),
    });
    const release = () => { if (clickFace != null && !job) { const q = engine.model.quads[clickFace]; if (q) engine.setTex(q.tex, clickFace); clickFace = null; } };
    host.addEventListener('pointerup', release);
    const wheel = (e: WheelEvent) => { e.preventDefault(); api.zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0012))); };
    host.addEventListener('wheel', wheel, { passive: false });
    const off = engine.onPixels((p) => { const e = texs.get(p); if (e) e.stale = true; });
    let prev = app();
    const unsub = useApp.subscribe((s) => {
      if (s.rev.model !== prev.rev.model || s.tint !== prev.tint || s.shade !== prev.shade) rebuild();
      if (s.activeFace !== prev.activeFace || s.rev.model !== prev.rev.model) showFace();
      if (s.ortho !== prev.ortho || s.view !== prev.view) { place(); showFace(); }
      if (s.playing !== prev.playing) for (const e of texs.values()) e.stale = true;
      prev = s;
    });
    const lost = (e: Event) => { e.preventDefault(); }, back = () => { for (const e of texs.values()) e.stale = true; need = true; };
    el.addEventListener('webglcontextlost', lost);
    el.addEventListener('webglcontextrestored', back);
    rebuild();
    place();
    return () => { cancelAnimationFrame(raf); ro.disconnect(); unbind(); off(); unsub(); host.removeEventListener('pointerup', release); host.removeEventListener('wheel', wheel); for (const e of texs.values()) e.t.dispose(); gl.dispose(); el.remove(); };
  }, []);
  return <div ref={ref} className="viewport-host" onDoubleClick={() => { if (!main) setApp({ view: '3d' }); }} />;
}
