import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { hexToRgb } from '../core/pixels';
import { add, dot, elementTransform, mul, norm, sub, type Dir, type ElementJson, type Quad, type V3 } from '../core/model';
import { DIR_AXIS, isMax, moveEl, setSide } from '../core/modeledit';
import { pick } from '../core/surface';
import { engine } from '../state/engine';
import { app, setApp, toast, useApp, isStroke } from '../state/store';
import { modeler } from '../state/modeler';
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
  /** Poignées de l'éditeur de modèles visibles à l'écran. */
  handles: (): Handle[] => [],
};
/** Multiplicateur de lumière : plein jour, ombre, nuit, torche. Appliqué à l'aperçu seulement. */
const LIGHTS = { full: [1, 1, 1], shade: [0.62, 0.64, 0.7], night: [0.22, 0.25, 0.36], torch: [0.95, 0.74, 0.5] } as const;
interface Handle { id: string; x: number; y: number }
const AXIS_COLOR = [0xff6473, 0x86e07a, 0x5ca8ff];
const SIDES: Dir[] = ['east', 'west', 'up', 'down', 'south', 'north'];
const RAD = Math.PI / 180;
export const withPivot = (el: ElementJson, k: 0 | 1 | 2, v: number): ElementJson => { const origin = [...(el.rotation?.origin ?? [8, 8, 8])] as V3; origin[k] = v; return { ...el, rotation: { axis: 'y', angle: 0, ...el.rotation, origin } }; };

export function View3D({ main }: { main: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const mainRef = useRef(main);
  mainRef.current = main;

  useEffect(() => {
    const host = ref.current!;
    let gl: THREE.WebGLRenderer;
    try { gl = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false }); } catch { host.textContent = 'WebGL n’est pas disponible dans ce navigateur : la vue 3D est désactivée, la 2D reste utilisable.'; return; }
    gl.outputColorSpace = THREE.LinearSRGBColorSpace;
    gl.setClearColor(app().bg);
    const el = gl.domElement;
    el.className = 'viewport';
    el.dataset.testid = 'view3d';
    host.append(el);
    const scene = new THREE.Scene(), root = new THREE.Group(), persp = new THREE.PerspectiveCamera(30, 1, 1, 4000), orth = new THREE.OrthographicCamera(-1, 1, 1, -1, -2000, 4000);
    scene.add(root);
    const outline = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x38bdf8, depthTest: false }));
    outline.renderOrder = 9999;
    scene.add(outline);
    // Repères de l'éditeur de modèles : sol de 16 × 16, limites du bloc, lettre N côté nord.
    const ground = new THREE.Group(), gizmo = new THREE.Group(), lines = (p: number[], color: number, opacity: number) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity })); };
    { const p: number[] = [], e: number[] = []; for (let i = 0; i <= 16; i++) p.push(i, 0, 0, i, 0, 16, 0, 0, i, 16, 0, i); for (const a of [0, 16]) for (const b of [0, 16]) e.push(a, 0, b, a, 16, b, a, 16, 0, a, 16, 16, 0, 16, b, 16, 16, b); ground.add(lines(p, 0xffffff, 0.16), lines(e, 0xffffff, 0.14), lines([9.2, 0, -1, 9.2, 0, -3.6, 9.2, 0, -3.6, 6.8, 0, -1, 6.8, 0, -1, 6.8, 0, -3.6], 0xffffff, 0.7)); }
    scene.add(ground, gizmo);
    const drop = (g: THREE.Group) => { g.traverse((o) => { if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } }); g.clear(); };
    interface Grip { id: string; axis: V3; at: V3; dir?: Dir; k: 0 | 1 | 2; obj: THREE.Object3D }
    let grips: Grip[] = [];
    const modeling = () => !!engine.me && app().mode3d === 'model' && mainRef.current;
    const buildGizmo = () => {
      drop(gizmo);
      grips = [];
      ground.visible = !!engine.me;
      const me = engine.me;
      need = true;
      if (!me || !modeling()) return;
      const over = (o: THREE.Object3D, n = 10000) => { o.renderOrder = n; o.traverse((c) => { const m = (c as THREE.Mesh).material as THREE.Material | undefined; if (m) { m.depthTest = false; m.transparent = true; } }); return o; };
      const els = me.json.elements!;
      me.sel.forEach((i, n) => {
        const el = els[i];
        if (!el) return;
        const t = elementTransform(el) ?? ((p: V3) => p), c = [0, 1, 2, 3, 4, 5, 6, 7].map((b) => t([b & 1 ? el.to[0] : el.from[0], b & 2 ? el.to[1] : el.from[1], b & 4 ? el.to[2] : el.from[2]])), p: number[] = [];
        for (const [a, b] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]) p.push(...c[a], ...c[b]);
        gizmo.add(over(lines(p, 0x38bdf8, n === me.sel.length - 1 ? 0.9 : 0.5), 9998));
      });
      const el = els[me.sel[me.sel.length - 1]];
      if (!el) return;
      const t = elementTransform(el) ?? ((p: V3) => p), mid = mul(add(el.from, el.to), 0.5), g = app().gizmo;
      if (g === 'size') {
        for (const d of SIDES) {
          const k = DIR_AXIS[d], at: V3 = [...mid], u: V3 = [0, 0, 0];
          at[k] = (isMax(d) ? el.to : el.from)[k]; u[k] = isMax(d) ? 1 : -1;
          const P = t(at), axis = norm(sub(t(add(at, u)), P)), obj = over(new THREE.Mesh(new THREE.SphereGeometry(6.5, 16, 12), new THREE.MeshBasicMaterial({ color: AXIS_COLOR[k] })));
          grips.push({ id: d, axis, at: P, dir: d, k, obj });
          gizmo.add(obj);
        }
      } else {
        const at = g === 'pivot' ? el.rotation?.origin ?? [8, 8, 8] : t(mid);
        for (const k of [0, 1, 2] as const) {
          const axis: V3 = [0, 0, 0];
          axis[k] = 1;
          const m = () => new THREE.MeshBasicMaterial({ color: AXIS_COLOR[k] }), obj = new THREE.Group(), shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 46, 8), m()), head = new THREE.Mesh(new THREE.ConeGeometry(6, 16, 16), m());
          shaft.position.y = 31; head.position.y = 62;
          obj.add(shaft, head);
          obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...axis));
          grips.push({ id: 'xyz'[k], axis, at: at as V3, k, obj: over(obj) });
          gizmo.add(obj);
        }
        gizmo.add(Object.assign(over(new THREE.Mesh(new THREE.SphereGeometry(g === 'pivot' ? 6 : 4, 16, 12), new THREE.MeshBasicMaterial({ color: g === 'pivot' ? 0xffd166 : 0xffffff })), 10001), { name: 'hub' }));
      }
      placeGizmo();
    };
    /** Les poignées gardent la même taille à l'écran, quel que soit le zoom. */
    const unit = (p: V3) => (app().ortho ? 1 / pxPerUnit() : (new THREE.Vector3(...p).distanceTo(persp.position) * 2 * Math.tan(15 * RAD)) / H);
    const placeGizmo = () => {
      for (const g of grips) { const k = unit(g.at); g.obj.scale.setScalar(k); g.obj.position.set(...(g.dir ? add(g.at, mul(g.axis, 9 * k)) : g.at)); }
      const hub = gizmo.getObjectByName('hub');
      if (hub && grips[0]) { hub.position.set(...grips[0].at); hub.scale.setScalar(unit(grips[0].at)); }
    };
    const onScreen = (p: V3) => { const q = new THREE.Vector3(...p).project(cam()); return { x: ((q.x + 1) / 2) * W, y: ((1 - q.y) / 2) * H }; };
    /** Points sensibles d'une poignée : une flèche vue par la pointe disparaît au profit des deux autres. */
    const reach = (g: Grip) => {
      const k = unit(g.at);
      if (g.dir) return [onScreen(add(g.at, mul(g.axis, 9 * k)))];
      const a = onScreen(g.at), b = onScreen(add(g.at, mul(g.axis, 66 * k)));
      return Math.hypot(a.x - b.x, a.y - b.y) < 14 ? [] : [0.35, 0.5, 0.65, 0.8, 1].map((f) => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }));
    };
    const grab = (x: number, y: number, touch: boolean): Grip | null => {
      let best: Grip | null = null, d = touch ? 26 : 13;
      for (const g of grips) for (const p of reach(g)) { const k = Math.hypot(p.x - x, p.y - y); if (k < d) { d = k; best = g; } }
      return best;
    };
    /** Abscisse, le long de l'axe de la poignée, du point le plus proche du rayon visé. */
    const along = (g: Grip, x: number, y: number) => {
      const r = ray(x, y), w = sub(g.at, r.o), b = dot(g.axis, r.d), den = 1 - b * b;
      return den < 1e-4 ? null : (b * dot(r.d, w) - dot(g.axis, w)) / den;
    };
    let held: { g: Grip; t0: number; last: number; apply: (v: number) => void; label: string } | null = null;
    const hold = (g: Grip, x: number, y: number) => {
      const t0 = along(g, x, y), el = modeler.primary();
      if (t0 == null || !el) return;
      const step = app().snap, snap = (v: number) => Math.round(v / step) * step, k = g.k;
      // La valeur obtenue tombe sur la grille, pas seulement le déplacement.
      if (g.dir) { const d = g.dir, v0 = (isMax(d) ? el.to : el.from)[k], s = isMax(d) ? 1 : -1, i = engine.me!.sel[engine.me!.sel.length - 1]; held = { g, t0, last: 0, label: 'Taille', apply: (v) => modeler.preview((m) => { m.elements![i] = setSide(m.elements![i], d, snap(v0 + s * v)); }) }; } else if (app().gizmo === 'pivot') {
        const o = (el.rotation?.origin ?? [8, 8, 8])[k], i = engine.me!.sel[engine.me!.sel.length - 1];
        held = { g, t0, last: 0, label: 'Pivot', apply: (v) => modeler.preview((m) => { m.elements![i] = withPivot(m.elements![i], k, snap(o + v)); }) };
      } else {
        const a = el.from[k];
        held = { g, t0, last: 0, label: 'Déplacement', apply: (v) => { const d: V3 = [0, 0, 0]; d[k] = snap(a + v) - a; modeler.preview(modeler.map((e) => moveEl(e, d))); } };
      }
    };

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
    /** Dans une vue plus haute que large, la caméra recule pour que le modèle tienne en largeur. */
    const narrow = () => Math.max(1, (H / W) * 0.85);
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
    /** Guide de dessin et arêtes, tracés juste au-dessus des faces. */
    const marks = new THREE.Group();
    scene.add(marks);
    const buildMarks = () => {
      drop(marks);
      need = true;
      const { guide: g, edges } = app();
      if (!g.on && !edges) return;
      const a: number[] = [], b: number[] = [];
      for (const q of engine.model.quads) {
        const O = add(q.o, mul(q.n, 0.02)), line = (o: number[], s0: number, t0: number, s1: number, t1: number) => { for (const [s, t] of [[s0, t0], [s1, t1]]) o.push(...add(O, add(mul(q.eu, s), mul(q.ev, t)))); };
        if (edges) { line(b, 0, 0, 1, 0); line(b, 1, 0, 1, 1); line(b, 1, 1, 0, 1); line(b, 0, 1, 0, 0); }
        const f = g.on && a.length < 240000 ? engine.frameInfo(q.tex) : null;
        if (!f) continue;
        for (const [i, n] of [[0, f.fw], [1, f.fh]] as const) { const lo = Math.min(q.uv[i], q.uv[i + 2]) * n, hi = Math.max(q.uv[i], q.uv[i + 2]) * n; for (let k = Math.ceil(lo / g.size) * g.size; k <= hi + 1e-6; k += g.size) { const s = (k / n - q.uv[i]) / (q.uv[i + 2] - q.uv[i]); if (i) line(a, 0, s, 1, s); else line(a, s, 0, s, 1); } }
      }
      if (a.length) marks.add(lines(a, new THREE.Color(g.color).getHex(), g.opacity));
      if (b.length) marks.add(lines(b, 0xffffff, 0.65));
      marks.traverse((o) => { o.renderOrder = 9000; });
    };
    const rebuild = () => {
      const s = app();
      root.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
      root.clear();
      const used = new Set<string>(), tint = engine.tintHex(), tc = tint ? hexToRgb(tint).map((k) => k / 255) : [1, 1, 1];
      const groups: { tex: string; double: boolean; quads: Quad[] }[] = [];
      // L'ordre de déclaration est conservé : les overlays se dessinent par-dessus leur base.
      for (const q of engine.model.quads) { const g = groups[groups.length - 1]; if (g?.tex === q.tex && g.double === !!q.double) g.quads.push(q); else groups.push({ tex: q.tex, double: !!q.double, quads: [q] }); used.add(q.tex); }
      const light = new THREE.Color(...LIGHTS[s.light]), around = new THREE.Group(), mesh = (g: (typeof groups)[number], gi: number, to: THREE.Group) => {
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
        m.material.color = light;
        m.renderOrder = gi;
        to.add(m);
      };
      groups.forEach((g, gi) => mesh(g, gi, root));
      // Voisins de la scène : une géométrie par état, réutilisée à chaque place.
      const kinds = new Map<Quad[], THREE.Group>();
      for (const c of engine.around) {
        let g = kinds.get(c.quads);
        if (!g) {
          g = new THREE.Group();
          const l: typeof groups = [];
          for (const q of c.quads) { const e = l[l.length - 1]; if (e?.tex === q.tex && e.double === !!q.double) e.quads.push(q); else l.push({ tex: q.tex, double: !!q.double, quads: [q] }); used.add(q.tex); }
          l.forEach((e, i) => mesh(e, i, g!));
          kinds.set(c.quads, g);
        }
        const k = g.clone();
        k.position.set(c.at[0] * 16, c.at[1] * 16, c.at[2] * 16);
        around.add(k);
      }
      if (around.children.length) root.add(around);
      for (const [p, e] of texs) if (!used.has(p)) { e.t.dispose(); texs.delete(p); } else { e.stale = true; }
      buildMarks();
      frame();
    };
    /** Recentre la caméra sur un nouveau modèle sans bouger quand seul l'état change. */
    let shownKey = '';
    const frame = () => {
      const box = new THREE.Box3().setFromObject(root), part = new THREE.Vector3(8, 8, 8);
      if (box.isEmpty()) return;
      const c = engine.around.length ? box.getCenter(part) : box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()).length(), k = engine.model.kind;
      const key = `${engine.res?.key ?? ''}|${engine.around.length}`;
      if (key === shownKey) { need = true; return; }
      shownKey = key;
      const chest = k === 'entity' && /chest/.test(engine.res!.id);
      home = { yaw: k === 'item' || k === 'flat' ? 20 : chest ? 35 : k === 'entity' ? 155 : 135, pitch: k === 'flat' ? 8 : k === 'item' ? 12 : k === 'entity' ? 14 : 30, dist: Math.max(30, size * (k === 'block' ? 2.65 : 2.5)) * narrow(), target: c };
      yaw = home.yaw; pitch = home.pitch; dist = home.dist; target = home.target.clone();
      goal = null;
      place();
    };
    const api = {
      handles(): Handle[] { return grips.flatMap((g) => { const p = reach(g).at(-1); return p ? [{ id: g.id, ...p }] : []; }); },
      go(p: Preset) { if (p === 'reset') { dist = home.dist; target = home.target.clone(); goal = { yaw: home.yaw, pitch: home.pitch }; } else goal = { yaw: ANGLES[p][0], pitch: ANGLES[p][1] }; if (goal) goal.yaw = yaw + ((((goal.yaw - yaw) % 360) + 540) % 360) - 180; need = true; },
      turn(dx: number, dy: number) { const b = goal ?? { yaw, pitch }; goal = { yaw: b.yaw + dx, pitch: Math.max(-90, Math.min(90, b.pitch + dy)) }; need = true; },
      zoom(f: number) { dist = Math.min(600, Math.max(6, dist / f)); place(); },
      project(p: V3) { const q = new THREE.Vector3(...p).project(cam()); return { x: ((q.x + 1) / 2) * W, y: ((1 - q.y) / 2) * H }; },
      face(i: number) { const q = engine.model.quads[i]; if (!q) return; const [nx, ny, nz] = q.n; goal = { yaw: Math.abs(ny) > 0.95 ? yaw : Math.atan2(nx, nz) / RAD, pitch: Math.asin(Math.max(-1, Math.min(1, ny))) / RAD }; goal.yaw = yaw + ((((goal.yaw - yaw) % 360) + 540) % 360) - 180; goal.pitch = Math.abs(ny) > 0.95 ? goal.pitch : Math.max(goal.pitch, 12); need = true; },
    };
    Object.assign(view3d, api);

    const ro = new ResizeObserver(() => { const r = host.getBoundingClientRect(); if (!r.width || !r.height) return; const k = narrow(); W = r.width; H = r.height; dist *= narrow() / k; home.dist *= narrow() / k; gl.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); gl.setSize(W, H); place(); });
    ro.observe(host);

    let last = 0, tick = engine.tick;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(100, now - last);
      last = now;
      if (tick !== engine.tick) { tick = engine.tick; for (const [p, e] of texs) if (engine.anim(p)) e.stale = true; }
      if (goal) {
        const k = 1 - Math.pow(0.001, dt / 260);
        yaw += (goal.yaw - yaw) * k; pitch += (goal.pitch - pitch) * k;
        if (Math.abs(goal.yaw - yaw) + Math.abs(goal.pitch - pitch) < 0.05) { yaw = goal.yaw; pitch = goal.pitch; goal = null; }
        place();
      }
      if (!host.offsetParent && host.getClientRects().length === 0) return;
      for (const [p, e] of texs) if (e.stale) upload(p);
      if (need) { need = false; placeGizmo(); gl.render(scene, cam()); }
    };
    raf = requestAnimationFrame(loop);

    const showFace = () => {
      const i = app().activeFace, q = i != null ? engine.model.quads[i] : null;
      outline.visible = !!q && mainRef.current;
      if (q) { const k = mul(q.n, 0.03), c = [q.o, add(q.o, q.eu), add(add(q.o, q.eu), q.ev), add(q.o, q.ev)].map((p) => new THREE.Vector3(...add(p, k))); outline.geometry.dispose(); outline.geometry = new THREE.BufferGeometry().setFromPoints(c); }
      need = true;
    };
    let additive = false, job: 'stroke' | 'tool' | null = null, clickFace: number | null = null, lastAt = { x: 0, y: 0 }, plane: Quad | null = null;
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
        if (modeling()) { const g = grab(x, y, i.type === 'touch'); if (g) { hold(g, x, y); goal = null; return !!held; } }
        const h = hit(x, y);
        if (h) clickFace = engine.model.quads.indexOf(h.quad);
        else if (modeling()) clickFace = -1;
        additive = i.shift;
        if (modeling()) return false;
        if (!h || s.mode3d === 'orbit' || s.tool === 'hand' || s.tool === 'zoom') return false;
        if (s.tool === 'transform') { toast('La transformation se fait dans la vue 2D.'); setApp({ view: 'split' }); return false; }
        engine.setTex(h.quad.tex, clickFace);
        goal = null;
        if (isStroke(s.tool) && !i.alt) { job = 'stroke'; lastAt = { x, y }; tools.strokeBegin3D(h, i, x, y); tools.stroke3D(x, y, i, ray, pxPerUnit(), true); } else { job = 'tool'; plane = h.quad; tools.down(h.quad.tex, { x: h.x, y: h.y }, i, tools.faceRect(h.quad)); }
        return true;
      },
      draw(x, y, i) {
        if (held) { const t = along(held.g, x, y), v = t == null ? null : Math.round((t - held.t0) * 1e3) / 1e3; if (v != null && v !== held.last) { held.last = v; held.apply(v); } return; }
        if (job === 'stroke') { if (x !== lastAt.x || y !== lastAt.y) { lastAt = { x, y }; tools.stroke3D(x, y, i, ray, pxPerUnit(), false); } } else if (plane) { const p = onPlane(x, y, plane); if (p) tools.move(p, i); }
      },
      end() { if (held) { const { label } = held; held = null; modeler.commit(label); return; } if (job === 'stroke') tools.strokeEnd3D(); else tools.up(); job = null; plane = null; },
      cancel() { if (held) { held = null; modeler.cancel(); return; } tools.cancel(); job = null; plane = null; },
      pan(dx, dy, e) {
        if (app().lockCam) { clickFace = null; return; }
        goal = null;
        if (Math.abs(dx) + Math.abs(dy) > 0) clickFace = null;
        if (e.shiftKey || e.buttons === 4) { const k = 1 / pxPerUnit(), c = cam(), r = new THREE.Vector3(), u = new THREE.Vector3(); c.matrixWorld.extractBasis(r, u, new THREE.Vector3()); target.addScaledVector(r, -dx * k).addScaledVector(u, dy * k); } else if (app().tool === 'zoom' && e.buttons === 1) dist = Math.min(600, Math.max(6, dist * Math.exp(dy / 120)));
        else { yaw -= dx * 0.45; pitch = Math.max(-90, Math.min(90, pitch + dy * 0.45)); }
        place();
      },
      pinch(_cx, _cy, dx, dy, k) { if (app().lockCam) return; goal = null; yaw -= dx * 0.45; pitch = Math.max(-90, Math.min(90, pitch + dy * 0.45)); dist = Math.min(600, Math.max(6, dist / k)); place(); },
      pick(x, y) { if (!mainRef.current || modeling()) return false; const h = hit(x, y); if (!h) return false; clickFace = null; tools.pickAt(h.quad.tex, { x: h.x, y: h.y }); return true; },
      fit: () => api.go('reset'),
    });
    const release = () => { if (clickFace != null && !job && modeling()) { const q = engine.model.quads[clickFace]; clickFace = null; if (q) modeler.select(q.el!, additive, q.dir); else if (!additive) modeler.select(null); return; } if (clickFace != null && !job) { const q = engine.model.quads[clickFace]; if (q) engine.setTex(q.tex, clickFace); clickFace = null; } };
    host.addEventListener('pointerup', release);
    const wheel = (e: WheelEvent) => { e.preventDefault(); if (app().lockCam) return; api.zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0012))); };
    host.addEventListener('wheel', wheel, { passive: false });
    const off = engine.onPixels((p) => { const e = texs.get(p); if (e) e.stale = true; });
    let prev = app();
    const unsub = useApp.subscribe((s) => {
      if (s.rev.model !== prev.rev.model || s.tint !== prev.tint || s.shade !== prev.shade || s.light !== prev.light) rebuild();
      if (s.scene !== prev.scene) void engine.buildModel();
      if (s.activeFace !== prev.activeFace || s.rev.model !== prev.rev.model) showFace();
      if (s.rev.model !== prev.rev.model || s.mode3d !== prev.mode3d || s.gizmo !== prev.gizmo || s.view !== prev.view) buildGizmo();
      if (s.bg !== prev.bg) { gl.setClearColor(s.bg); need = true; }
      if (s.guide !== prev.guide || s.edges !== prev.edges) buildMarks();
      if (s.ortho !== prev.ortho || s.view !== prev.view) { place(); showFace(); }
      if (s.playing !== prev.playing) for (const e of texs.values()) e.stale = true;
      prev = s;
    });
    const lost = (e: Event) => { e.preventDefault(); }, back = () => { for (const e of texs.values()) e.stale = true; need = true; };
    el.addEventListener('webglcontextlost', lost);
    el.addEventListener('webglcontextrestored', back);
    rebuild();
    place();
    buildGizmo();
    return () => { cancelAnimationFrame(raf); ro.disconnect(); unbind(); off(); unsub(); host.removeEventListener('pointerup', release); host.removeEventListener('wheel', wheel); for (const e of texs.values()) e.t.dispose(); drop(ground); drop(gizmo); drop(marks); gl.dispose(); el.remove(); };
  }, []);
  return <div ref={ref} className="viewport-host" onDoubleClick={() => { if (!main) setApp({ view: '3d' }); }} />;
}
