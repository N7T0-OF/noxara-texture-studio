/*
 * Modèles Minecraft → liste de quadrilatères. Un quad porte à la fois sa position 3D et sa zone
 * d'UV, liées par une application affine : c'est elle qui relie peinture 3D et texture 2D.
 * Unités : 16 = un bloc. Les UV sont normalisées (0-1) sur une image de la texture.
 */
export type V3 = [number, number, number];
export type Dir = 'up' | 'down' | 'north' | 'south' | 'east' | 'west';
export const DIRS: Dir[] = ['up', 'down', 'north', 'south', 'east', 'west'];
export const DIR_LABEL: Record<Dir, string> = { up: 'Dessus', down: 'Dessous', north: 'Nord', south: 'Sud', east: 'Est', west: 'Ouest' };
export const DIR_N: Record<Dir, V3> = { up: [0, 1, 0], down: [0, -1, 0], north: [0, 0, -1], south: [0, 0, 1], east: [1, 0, 0], west: [-1, 0, 0] };

export interface Quad {
  /** Position du coin d'UV (uv[0], uv[1]). */
  o: V3;
  /** Vecteurs 3D parcourus quand u (resp. v) va de uv[0] à uv[2] (resp. uv[1] à uv[3]). */
  eu: V3;
  ev: V3;
  uv: [number, number, number, number];
  tex: string;
  n: V3;
  tint: number;
  shade: number;
  /** Face avant la rotation de l'état de bloc. */
  dir: Dir | null;
  part?: string;
  /** Rang de l'élément dans le modèle JSON. */
  el?: number;
  /** Couche externe d'entité : on peint au travers de ses pixels vides. */
  overlay?: boolean;
  double?: boolean;
}
export interface Model { quads: Quad[]; kind: 'block' | 'item' | 'entity' | 'flat' }

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3) => Math.hypot(...a);
export const norm = (a: V3): V3 => mul(a, 1 / (len(a) || 1));
export function rotate(p: V3, axis: 0 | 1 | 2, rad: number): V3 {
  const c = Math.cos(rad), s = Math.sin(rad), i = (axis + 1) % 3, j = (axis + 2) % 3;
  const o: V3 = [...p];
  o[i] = p[i] * c - p[j] * s;
  o[j] = p[i] * s + p[j] * c;
  return o;
}
const RAD = Math.PI / 180;
const clean = (v: V3): V3 => v.map((x) => (Math.abs(x - Math.round(x)) < 1e-9 ? Math.round(x) : x)) as V3;
export function mapQuad(q: Quad, f: (p: V3) => V3): Quad {
  const z = f([0, 0, 0]), d = (v: V3) => clean(sub(f(v), z));
  return { ...q, o: clean(f(q.o)), eu: d(q.eu), ev: d(q.ev), n: norm(d(q.n)) };
}
const shadeOf = (n: V3) => Math.min(1, n[0] * n[0] * 0.6 + n[1] * n[1] * ((3 + n[1]) / 4) + n[2] * n[2] * 0.8);

// --- JSON des modèles ---
export interface FaceJson { uv?: [number, number, number, number]; texture: string; cullface?: string; rotation?: number; tintindex?: number }
export interface ElementJson {
  from: V3; to: V3; name?: string; shade?: boolean;
  rotation?: { origin?: V3; axis?: 'x' | 'y' | 'z'; angle?: number; x?: number; y?: number; z?: number; rescale?: boolean };
  faces: Partial<Record<Dir, FaceJson>>;
}
export interface ModelJson { parent?: string; textures?: Record<string, string | { sprite: string }>; elements?: ElementJson[]; display?: unknown; [k: string]: unknown }
export interface Resolved { textures: Record<string, string>; elements: ElementJson[] | null; generated: boolean }

/** Texture montrée à la place d'une texture introuvable, comme le damier du jeu. */
export const MISSING = 'missingno';
/** Rotation propre d'un élément, appliquée à un point du modèle. */
export function elementTransform(el: ElementJson): ((p: V3) => V3) | null {
  const R = el.rotation;
  if (!R) return null;
  const og = R.origin ?? [8, 8, 8];
  const rots: [0 | 1 | 2, number][] = R.axis ? [[(['x', 'y', 'z'] as const).indexOf(R.axis) as 0 | 1 | 2, R.angle ?? 0]] : [[0, R.x ?? 0], [1, R.y ?? 0], [2, R.z ?? 0]];
  return (p) => {
    let t = sub(p, og);
    for (const [a, deg] of rots) {
      if (!deg) continue;
      t = rotate(t, a, deg * RAD);
      if (R.rescale) { const k = 1 / Math.max(Math.abs(Math.cos(deg * RAD)), Math.abs(Math.sin(deg * RAD))); t = t.map((c, i) => (i === a ? c : c * k)) as V3; }
    }
    return add(t, og);
  };
}

/** « dirt » → « minecraft:dirt ». */
export const fullId = (id: string) => (id.includes(':') ? id : `minecraft:${id}`);
export const assetPath = (id: string, kind: string, ext = 'json') => { const [ns, p] = fullId(id).split(':'); return `assets/${ns}/${kind}/${p}.${ext}`; };
export const texPath = (id: string) => assetPath(id, 'textures', 'png');
export type JsonSource = (path: string) => unknown;

export function resolveModel(id: string, get: JsonSource): Resolved | null {
  const textures: Record<string, string> = {};
  let elements: ElementJson[] | null = null, generated = false, cur: string | undefined = id;
  for (let depth = 0; cur && depth < 32; depth++) {
    if (/builtin\/generated$/.test(cur) || /(^|:)item\/generated$/.test(cur)) { generated = true; break; }
    const m = get(assetPath(cur, 'models')) as ModelJson | null;
    if (!m) { if (!depth) return null; break; }
    for (const [k, v] of Object.entries(m.textures ?? {})) if (!(k in textures)) textures[k] = typeof v === 'string' ? v : v.sprite;
    if (!elements && m.elements) elements = m.elements;
    cur = m.parent;
  }
  return { textures, elements, generated: generated && !elements };
}
export function resolveTexture(ref: string, textures: Record<string, string>): string | null {
  for (let i = 0; i < 16 && ref; i++) {
    const key = ref.startsWith('#') ? ref.slice(1) : ref in textures && !ref.includes('/') ? ref : null;
    if (key === null) return texPath(ref);
    ref = textures[key];
  }
  return null;
}

type Corner = [V3, V3, V3]; // coin haut-gauche, axe u, axe v (face vue de l'extérieur)
function faceFrame(d: Dir, [x0, y0, z0]: V3, [x1, y1, z1]: V3): Corner {
  const w = x1 - x0, h = y1 - y0, l = z1 - z0;
  switch (d) {
    case 'up': return [[x0, y1, z0], [w, 0, 0], [0, 0, l]];
    case 'down': return [[x0, y0, z1], [w, 0, 0], [0, 0, -l]];
    case 'north': return [[x1, y1, z0], [-w, 0, 0], [0, -h, 0]];
    case 'south': return [[x0, y1, z1], [w, 0, 0], [0, -h, 0]];
    case 'west': return [[x0, y1, z0], [0, 0, l], [0, -h, 0]];
    case 'east': return [[x1, y1, z1], [0, 0, -l], [0, -h, 0]];
  }
}
export function defaultUV(d: Dir, [x0, y0, z0]: V3, [x1, y1, z1]: V3): [number, number, number, number] {
  switch (d) {
    case 'up': return [x0, z0, x1, z1];
    case 'down': return [x0, 16 - z1, x1, 16 - z0];
    case 'north': return [16 - x1, 16 - y1, 16 - x0, 16 - y0];
    case 'south': return [x0, 16 - y1, x1, 16 - y0];
    case 'west': return [z0, 16 - y1, z1, 16 - y0];
    case 'east': return [16 - z1, 16 - y1, 16 - z0, 16 - y0];
  }
}
/** `fallback` : texture des faces dont la référence ne mène nulle part ; sans elle, la face est omise. */
export function elementQuads(els: ElementJson[], textures: Record<string, string>, fallback?: string): Quad[] {
  const out: Quad[] = [];
  els.forEach((el, ei) => {
    const turn = elementTransform(el);
    for (const d of DIRS) {
      const f = el.faces?.[d];
      if (!f) continue;
      const tex = resolveTexture(f.texture, textures) ?? fallback;
      if (!tex) continue;
      const [tl, u, v] = faceFrame(d, el.from, el.to);
      const uv = (f.uv ?? defaultUV(d, el.from, el.to)).map((k) => k / 16) as Quad['uv'];
      // Sommets dans l'ordre de Minecraft : haut-gauche, bas-gauche, bas-droite, haut-droite.
      const P = [tl, add(tl, v), add(add(tl, u), v), add(tl, u)];
      const r = (((f.rotation ?? 0) / 90) % 4 + 4) % 4;
      const o = P[(4 - r) % 4], pu = P[(7 - r) % 4], pv = P[(5 - r) % 4];
      let q: Quad = { o, eu: sub(pu, o), ev: sub(pv, o), uv, tex, n: DIR_N[d], tint: f.tintindex ?? -1, shade: 1, dir: d, el: ei, part: el.name ?? (els.length > 1 ? `Élément ${ei + 1}` : undefined) };
      if (turn) q = mapQuad(q, turn);
      q.shade = el.shade === false ? 1 : shadeOf(q.n);
      // Plan sans épaisseur (fleurs, herbes) : visible des deux côtés si la face opposée manque.
      const ax = { up: 1, down: 1, north: 2, south: 2, east: 0, west: 0 }[d];
      const opp = ({ up: 'down', down: 'up', north: 'south', south: 'north', east: 'west', west: 'east' } as const)[d];
      if (el.from[ax] === el.to[ax] && !el.faces[opp]) q.double = true;
      out.push(q);
    }
  });
  return out;
}
/** Rotation d'un état de bloc (x puis y, par pas de 90°), avec `uvlock` éventuel. */
export function rotateState(qs: Quad[], x = 0, y = 0, z = 0, uvlock = false): Quad[] {
  if (!x && !y && !z) return qs;
  return qs.map((q) => {
    const r = mapQuad(q, (p) => add(rotate(rotate(rotate(sub(p, [8, 8, 8]), 2, -z * RAD), 0, -x * RAD), 1, -y * RAD), [8, 8, 8]));
    r.shade = q.shade === 1 && Math.abs(q.n[1]) < 0.99 ? 1 : shadeOf(r.n);
    if (uvlock) {
      const d = DIRS.find((k) => dot(DIR_N[k], r.n) > 0.999);
      if (d) {
        const a = r.o, b = add(add(r.o, r.eu), r.ev);
        const lo = a.map((v, i) => Math.min(v, b[i])) as V3, hi = a.map((v, i) => Math.max(v, b[i])) as V3;
        const [o, eu, ev] = faceFrame(d, lo, hi);
        return { ...r, o, eu, ev, uv: defaultUV(d, lo, hi).map((k) => k / 16) as Quad['uv'] };
      }
    }
    return r;
  });
}

// --- États de bloc ---
interface Apply { model: string; x?: number; y?: number; z?: number; uvlock?: boolean; weight?: number }
type When = Record<string, unknown>;
export interface BlockStateJson { variants?: Record<string, Apply | Apply[]>; multipart?: { when?: When; apply: Apply | Apply[] }[] }
const first = (a: Apply | Apply[]) => (Array.isArray(a) ? a[0] : a);

/** Propriétés réglables d'un bloc et leurs valeurs, déduites du fichier d'états. */
export function stateProps(bs: BlockStateJson): Record<string, string[]> {
  const out: Record<string, Set<string>> = {};
  const put = (k: string, v: string) => (out[k] ??= new Set()).add(v);
  for (const key of Object.keys(bs.variants ?? {})) for (const kv of key.split(',')) { const [k, v] = kv.split('='); if (v !== undefined) put(k, v); }
  const walk = (w?: When) => {
    for (const [k, v] of Object.entries(w ?? {})) {
      if (Array.isArray(v)) v.forEach((s) => walk(s as When));
      else {
        for (const s of String(v).replace(/^!/, '').split('|')) put(k, s);
        const b = String(v);
        if (b === 'true') put(k, 'false');
        else if (b === 'false') put(k, 'true');
        else if (/^(low|tall)/.test(b)) put(k, 'none');
      }
    }
  };
  bs.multipart?.forEach((m) => walk(m.when));
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, [...v]]));
}
const PREFER: Record<string, string[]> = { facing: ['north'], half: ['lower', 'bottom'], axis: ['y'], shape: ['straight', 'north_south'], type: ['bottom', 'single'], snowy: ['false'], lit: ['false'], open: ['false'], powered: ['false'], up: ['true', 'false'], face: ['floor'] };
export function defaultState(bs: BlockStateJson): Record<string, string> {
  const props = stateProps(bs);
  const s = Object.fromEntries(Object.entries(props).map(([k, v]) => [k, PREFER[k]?.find((p) => v.includes(p)) ?? (v.includes('false') ? 'false' : v.includes('none') ? 'none' : v[v.length - 1])]));
  // Une clôture ou une vitre isolée n'est qu'un poteau : on la relie au nord et au sud.
  if (bs.multipart) for (const k of ['north', 'south']) if (props[k]) s[k] = props[k].find((v) => v === 'true' || v === 'low' || v === 'side') ?? s[k];
  if (bs.multipart && 'age' in props) s.age = props.age[props.age.length - 1];
  return s;
}
/** Entrée du fichier d'états qui correspond à un état donné. */
export function variantKey(bs: BlockStateJson, state: Record<string, string>): string | null {
  const keys = Object.keys(bs.variants ?? {});
  return keys.find((key) => !key || key.split(',').every((kv) => { const [k, v] = kv.split('='); return v === undefined || state[k] === v; })) ?? keys[0] ?? null;
}
/** La clé « # » de l'état choisit le tirage quand le jeu en propose plusieurs au hasard. */
export function stateModels(bs: BlockStateJson, state: Record<string, string>): Apply[] {
  if (bs.variants) {
    const ok = variantKey(bs, state), v = ok == null ? undefined : bs.variants[ok];
    return v ? [Array.isArray(v) ? v[Math.min(v.length - 1, +(state['#'] ?? 0))] : v] : [];
  }
  const test = (w: When): boolean => Object.entries(w).every(([k, v]) => {
    if (k === 'OR') return (v as When[]).some(test);
    if (k === 'AND') return (v as When[]).every(test);
    const s = String(v), neg = s.startsWith('!');
    return s.slice(neg ? 1 : 0).split('|').includes(state[k] ?? '') !== neg;
  });
  return (bs.multipart ?? []).filter((m) => !m.when || test(m.when)).map((m) => first(m.apply));
}

// --- Objets plats extrudés ---
export function itemQuads(layers: string[], alphaOf: (tex: string) => { w: number; h: number; opaque: (x: number, y: number) => boolean } | null): Quad[] {
  const out: Quad[] = [];
  layers.forEach((tex, tint) => {
    const base = { tex, tint, dir: null, shade: 1 } as const;
    out.push({ ...base, o: [0, 16, 8.5], eu: [16, 0, 0], ev: [0, -16, 0], uv: [0, 0, 1, 1], n: [0, 0, 1], part: 'Avant' });
    out.push({ ...base, o: [0, 16, 7.5], eu: [16, 0, 0], ev: [0, -16, 0], uv: [0, 0, 1, 1], n: [0, 0, -1], part: 'Arrière' });
    const a = alphaOf(tex);
    if (!a || a.w > 256) return;
    const { w, h, opaque } = a, sx = 16 / w, sy = 16 / h;
    const op = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && opaque(x, y);
    const run = (n: number, edge: (i: number) => boolean, emit: (a: number, b: number) => void) => {
      for (let i = 0; i < n; i++) if (edge(i)) { const s = i; while (i < n && edge(i)) i++; emit(s, i); }
    };
    for (let y = 0; y < h; y++) for (const d of [-1, 1]) run(w, (x) => op(x, y) && !op(x, y + d), (x0, x1) => out.push({
      ...base, o: [x0 * sx, 16 - (d < 0 ? y : y + 1) * sy, 7.5], eu: [(x1 - x0) * sx, 0, 0], ev: [0, 0, 1], uv: [x0 / w, y / h, x1 / w, (y + 1) / h], n: [0, -d, 0], shade: d < 0 ? 1 : 0.6, part: 'Tranche',
    }));
    for (let x = 0; x < w; x++) for (const d of [-1, 1]) run(h, (y) => op(x, y) && !op(x + d, y), (y0, y1) => out.push({
      ...base, o: [(d < 0 ? x : x + 1) * sx, 16 - y0 * sy, 7.5], eu: [0, 0, 1], ev: [0, -(y1 - y0) * sy, 0], uv: [x / w, y0 / h, (x + 1) / w, y1 / h], n: [d, 0, 0], shade: 0.75, part: 'Tranche',
    }));
  });
  return out;
}
export function flatQuads(tex: string, w: number, h: number): Quad[] {
  const k = 16 / Math.max(w, h), W = w * k, H = h * k;
  return [{ o: [8 - W / 2, 8 + H / 2, 8], eu: [W, 0, 0], ev: [0, -H, 0], uv: [0, 0, 1, 1], tex, n: [0, 0, 1], tint: -1, shade: 1, dir: null, double: true }];
}
export function cubeQuads(tex: string): Quad[] {
  return elementQuads([{ from: [0, 0, 0], to: [16, 16, 16], faces: Object.fromEntries(DIRS.map((d) => [d, { texture: '#a' }])) }], { a: tex.replace(/^assets\/([^/]+)\/textures\/(.+)\.png$/, '$1:$2') });
}

/** Transforme un modèle pour donner sa propre texture à chaque direction de face. */
export function splitFaces(name: string, r: Resolved): { model: ModelJson; copies: { from: string; to: string }[] } | null {
  if (!r.elements) return null;
  const [ns, short] = fullId(name).split(':');
  const textures: Record<string, string> = {}, copies = new Map<string, string>();
  const perDir = new Map<Dir, string[]>();
  const elements = r.elements.map((el) => ({
    ...el,
    faces: Object.fromEntries(Object.entries(el.faces).map(([d, f]) => {
      const src = resolveTexture(f!.texture, r.textures);
      if (!src) return [d, f];
      const list = perDir.get(d as Dir) ?? [];
      perDir.set(d as Dir, list);
      if (!list.includes(src)) list.push(src);
      const i = list.indexOf(src), key = i ? `${d}_${i + 1}` : d, id = `${ns}:block/${short}_${key}`;
      textures[key] = id;
      copies.set(texPath(id), src);
      return [d, { ...f, texture: `#${key}` }];
    })),
  })) as ElementJson[];
  const particle = textures.north ?? Object.values(textures)[0];
  return { model: { parent: 'minecraft:block/block', textures: { particle, ...textures }, elements }, copies: [...copies].map(([to, from]) => ({ from, to })) };
}
