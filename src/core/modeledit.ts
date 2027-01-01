import { add, defaultUV, DIR_LABEL, DIRS, fullId, resolveModel, resolveTexture, texPath, type Dir, type ElementJson, type FaceJson, type JsonSource, type ModelJson, type V3 } from './model';
import type { Issue } from './pack';

/* Opérations pures de l'éditeur de modèles : elles renvoient toujours un nouvel élément. */
type UV = [number, number, number, number];
export const LO = -16, HI = 32;
export const OPPOSITE: Record<Dir, Dir> = { up: 'down', down: 'up', north: 'south', south: 'north', east: 'west', west: 'east' };
export const DIR_AXIS: Record<Dir, 0 | 1 | 2> = { east: 0, west: 0, up: 1, down: 1, north: 2, south: 2 };
/** La face se trouve du côté des grandes coordonnées (`to`). */
export const isMax = (d: Dir) => d === 'up' || d === 'south' || d === 'east';
const round = (v: number) => Math.round(v * 1e4) / 1e4 + 0;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/**
 * Rotations acceptées par le jeu, relevées dans ses propres messages d'erreur : pas de 22,5° jusqu'à
 * 1.21.5, angle libre entre -45 et 45 dès 1.21.6 (format 63), trois axes sans limite dès 1.21.11 (format 75).
 */
export interface RotRules { step: number; max: number; multi: boolean }
export const rotRules = (format: number): RotRules => (format < 63 ? { step: 22.5, max: 45, multi: false } : format < 75 ? { step: 0, max: 45, multi: false } : { step: 0, max: 180, multi: true });
export function fitAngle(a: number, r: RotRules) { const v = r.step ? Math.round(a / r.step) * r.step : round(a); return clamp(v, -r.max, r.max); }
export const isMulti = (el: ElementJson) => !!el.rotation && !el.rotation.axis;

// --- Lecture ---
const num3 = (v: unknown, what: string): V3 => { if (!Array.isArray(v) || v.length !== 3 || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) throw new Error(`${what} doit contenir trois nombres.`); return v as V3; };
/** Vérifie la structure d'un modèle. Les champs inconnus (Blockbench, mods) sont gardés tels quels. */
export function parseModel(src: string): ModelJson {
  let m: ModelJson;
  try { m = JSON.parse(src); } catch (e) { throw new Error(`JSON invalide : ${(e as Error).message}`); }
  if (!m || typeof m !== 'object' || Array.isArray(m)) throw new Error('Un modèle est un objet JSON { … }.');
  if (m.parent !== undefined && typeof m.parent !== 'string') throw new Error('« parent » doit être un texte.');
  if (m.textures !== undefined) {
    if (!m.textures || typeof m.textures !== 'object' || Array.isArray(m.textures)) throw new Error('« textures » doit être un objet.');
    for (const [k, v] of Object.entries(m.textures)) if (typeof v !== 'string' && typeof v?.sprite !== 'string') throw new Error(`La texture « ${k} » doit être un texte.`);
  }
  if (m.elements !== undefined) {
    if (!Array.isArray(m.elements)) throw new Error('« elements » doit être une liste.');
    m.elements.forEach((el, i) => {
      const n = `Élément ${i + 1}`;
      if (!el || typeof el !== 'object') throw new Error(`${n} : objet attendu.`);
      num3(el.from, `${n} : « from »`); num3(el.to, `${n} : « to »`);
      const r = el.rotation;
      if (r !== undefined) {
        if (!r || typeof r !== 'object') throw new Error(`${n} : « rotation » doit être un objet.`);
        if (r.origin !== undefined) num3(r.origin, `${n} : « origin »`);
        if (r.axis !== undefined && !['x', 'y', 'z'].includes(r.axis)) throw new Error(`${n} : l’axe de rotation doit être x, y ou z.`);
        for (const k of ['angle', 'x', 'y', 'z'] as const) if (r[k] !== undefined && !Number.isFinite(r[k])) throw new Error(`${n} : angle de rotation invalide.`);
      }
      if (el.faces === undefined) el.faces = {};
      if (!el.faces || typeof el.faces !== 'object' || Array.isArray(el.faces)) throw new Error(`${n} : « faces » doit être un objet.`);
      for (const [d, f] of Object.entries(el.faces)) {
        if (!DIRS.includes(d as Dir)) throw new Error(`${n} : face inconnue « ${d} ».`);
        if (!f || typeof f.texture !== 'string') throw new Error(`${n}, face ${d} : « texture » manquante.`);
        if (f.uv !== undefined && (!Array.isArray(f.uv) || f.uv.length !== 4 || !f.uv.every((x) => Number.isFinite(x)))) throw new Error(`${n}, face ${d} : « uv » doit contenir quatre nombres.`);
        if (f.rotation !== undefined && ![0, 90, 180, 270].includes(f.rotation)) throw new Error(`${n}, face ${d} : rotation de 0, 90, 180 ou 270 attendue.`);
      }
    });
  }
  return m;
}
const sprite = (v: string | { sprite: string }) => (typeof v === 'string' ? v : v.sprite);
export const isFlatModel = (id: string, get: JsonSource) => !!resolveModel(id, get)?.generated;
/** Version autonome d'un modèle : ses éléments hérités y sont copiés, pour ne jamais toucher au parent. */
export function editableModel(id: string, get: JsonSource, own: ModelJson | null): ModelJson {
  const m = structuredClone(own ?? {}), r = resolveModel(id, get);
  if (!m.elements) m.elements = structuredClone(r?.elements ?? []);
  for (const el of m.elements) el.faces ??= {};
  return m;
}
/**
 * Objet plat → modèle 3D modifiable. Le parent « generated » est retiré (le jeu ignorerait les
 * éléments) et ses positions d'affichage en main sont recopiées.
 */
export function convertFlat(id: string, get: JsonSource, own: ModelJson | null): ModelJson {
  const { parent, ...m } = structuredClone(own ?? {}) as ModelJson, tex = resolveModel(id, get)?.textures ?? {}, display: Record<string, unknown> = { ...(m.display as object) };
  let cur = parent;
  for (let i = 0; cur && i < 16; i++) { const p = get(`assets/${fullId(cur).replace(':', '/models/')}.json`) as ModelJson | null; for (const [k, v] of Object.entries((p?.display as object) ?? {})) display[k] ??= v; cur = p?.parent; }
  const layers = Object.keys(tex).filter((k) => /^layer\d+$/.test(k)).sort();
  const elements = layers.map((k, i): ElementJson => { const e = i * 0.01; return { name: i ? `Plaque ${i + 1}` : 'Plaque', from: [0, 0, 7.5 - e], to: [16, 16, 8.5 + e], faces: { north: { uv: [16, 0, 0, 16], texture: `#${k}`, tintindex: i }, south: { uv: [0, 0, 16, 16], texture: `#${k}`, tintindex: i } } }; });
  return { gui_light: 'front', ...m, textures: { ...(tex.particle ? {} : { particle: `#${layers[0] ?? 'layer0'}` }), ...tex }, elements, display };
}
/** Ce qui change la liste des textures d'une ressource. */
export const textureSignature = (m: ModelJson | null) => (m ? JSON.stringify([m.parent, m.textures, [...new Set((m.elements ?? []).flatMap((e) => Object.values(e.faces).map((f) => f!.texture)))].sort(), !!m.elements]) : '');

// --- Éléments ---
export const sizeOf = (el: ElementJson): V3 => [0, 1, 2].map((i) => round(el.to[i] - el.from[i])) as V3;
/** Largeur et hauteur d'une face, dans le sens de ses UV par défaut. */
export function faceSize(el: ElementJson, d: Dir): [number, number] { const [w, h, l] = sizeOf(el); return DIR_AXIS[d] === 1 ? [w, l] : DIR_AXIS[d] === 0 ? [l, h] : [w, h]; }
/** UV par défaut ramenées dans 0-16 : hors de là, le jeu lirait la texture voisine. */
export function safeUV(el: ElementJson, d: Dir): UV {
  const u = defaultUV(d, el.from, el.to), out = [...u] as UV;
  for (const i of [0, 1]) { const w = Math.min(16, u[i + 2] - u[i]), a = clamp(u[i], 0, 16 - w); out[i] = round(a); out[i + 2] = round(a + w); }
  return out;
}
const inside = (u: UV) => u.every((v) => v >= 0 && v <= 16);
export const faceUV = (el: ElementJson, d: Dir): UV => el.faces[d]?.uv ?? defaultUV(d, el.from, el.to);
const mapFaces = (el: ElementJson, f: (k: FaceJson, d: Dir) => FaceJson): ElementJson['faces'] => Object.fromEntries(DIRS.filter((d) => el.faces[d]).map((d) => [d, f(el.faces[d]!, d)]));

/** Nouvelles limites : une face automatique le reste, une face à l'échelle 1 garde la taille de ses pixels. */
export function setBounds(el: ElementJson, from: V3, to: V3): ElementJson {
  const a = from.map((v) => round(clamp(v, LO, HI))) as V3, b = to.map((v, i) => round(clamp(Math.max(v, from[i]), LO, HI))) as V3, next: ElementJson = { ...el, from: a, to: b };
  next.faces = mapFaces(el, (f, d) => {
    if (!f.uv) return inside(defaultUV(d, a, b)) ? f : { ...f, uv: safeUV(next, d) };
    const turned = (f.rotation ?? 0) % 180 !== 0, o = faceSize(el, d), n = faceSize(next, d), uv = [...f.uv] as UV;
    for (const i of [0, 1]) {
      const k = turned ? 1 - i : i, w = f.uv[i + 2] - f.uv[i];
      if (o[k] === n[k] || Math.abs(Math.abs(w) - o[k]) > 1e-3) continue;
      const s = Math.sign(w) || 1, W = Math.min(16, n[k]), lo = clamp(Math.min(f.uv[i], f.uv[i + 2]), 0, 16 - W);
      uv[i] = round(s > 0 ? lo : lo + W); uv[i + 2] = round(s > 0 ? lo + W : lo);
    }
    return { ...f, uv };
  });
  return next;
}
/** Déplace l'élément et son pivot. La texture suit : les UV automatiques sont figées. */
export function moveEl(el: ElementJson, d: V3): ElementJson {
  const k = d.map((v, i) => clamp(v, LO - el.from[i], HI - el.to[i])) as V3;
  if (!k.some((v) => v)) return el;
  const r = el.rotation, mv = (p: V3) => add(p, k).map(round) as V3;
  return { ...el, from: mv(el.from), to: mv(el.to), ...(r && { rotation: { ...r, origin: mv(r.origin ?? [8, 8, 8]) } }), faces: mapFaces(el, (f, s) => (f.uv ? f : { ...f, uv: safeUV(el, s) })) };
}
export function setSide(el: ElementJson, d: Dir, v: number): ElementJson {
  const i = DIR_AXIS[d], a = [...el.from] as V3, b = [...el.to] as V3;
  if (isMax(d)) b[i] = Math.max(a[i], v); else a[i] = Math.min(b[i], v);
  return setBounds(el, a, b);
}
export function flipFace(f: FaceJson, el: ElementJson, d: Dir, horizontal: boolean): FaceJson {
  const u = f.uv ?? safeUV(el, d), h = horizontal === ((f.rotation ?? 0) % 180 === 0);
  return { ...f, uv: h ? [u[2], u[1], u[0], u[3]] : [u[0], u[3], u[2], u[1]] };
}
/** Reflet par rapport au centre du bloc. */
export function mirrorEl(el: ElementJson, axis: 0 | 1 | 2): ElementJson {
  const from = [...el.from] as V3, to = [...el.to] as V3;
  from[axis] = round(16 - el.to[axis]); to[axis] = round(16 - el.from[axis]);
  const swap = (d: Dir) => (DIR_AXIS[d] === axis ? OPPOSITE[d] : d), faces: ElementJson['faces'] = {};
  for (const d of DIRS) { const f = el.faces[d]; if (f) faces[swap(d)] = { ...flipFace(f, el, d, axis === 0 || (axis === 2 && DIR_AXIS[d] !== 1)), ...(f.cullface && { cullface: swap(f.cullface as Dir) }) }; }
  const r = el.rotation;
  let rotation = r;
  if (r) {
    const origin = [...(r.origin ?? [8, 8, 8])] as V3;
    origin[axis] = round(16 - origin[axis]);
    rotation = { ...r, origin };
    const ax = (['x', 'y', 'z'] as const)[axis];
    if (r.axis) rotation.angle = r.axis === ax ? r.angle ?? 0 : -(r.angle ?? 0) + 0;
    else for (const k of ['x', 'y', 'z'] as const) if (r[k] !== undefined && k !== ax) rotation[k] = -r[k]! + 0;
  }
  return { ...el, from, to, faces, ...(rotation && { rotation }) };
}
/** Quart de tour autour de l'axe vertical du bloc (nord → est). Impossible sur une rotation à trois axes. */
export function turnEl(el: ElementJson): ElementJson | null {
  if (isMulti(el)) return null;
  const p = ([x, y, z]: V3): V3 => [round(16 - z), y, x], a = p(el.from), b = p(el.to), faces: ElementJson['faces'] = {};
  const to: Record<Dir, Dir> = { north: 'east', east: 'south', south: 'west', west: 'north', up: 'up', down: 'down' };
  for (const d of DIRS) {
    const f = el.faces[d];
    if (!f) continue;
    const rot = ((f.rotation ?? 0) + (d === 'up' ? 90 : d === 'down' ? 270 : 0)) % 360, { rotation: _, ...rest } = f;
    faces[to[d]] = { ...rest, uv: f.uv ?? safeUV(el, d), ...(rot && { rotation: rot }), ...(f.cullface && { cullface: to[f.cullface as Dir] }) };
  }
  const r = el.rotation;
  return { ...el, from: [Math.min(a[0], b[0]), a[1], Math.min(a[2], b[2])], to: [Math.max(a[0], b[0]), b[1], Math.max(a[2], b[2])], faces, ...(r && { rotation: { ...r, origin: p(r.origin ?? [8, 8, 8]), axis: ({ x: 'z', y: 'y', z: 'x' } as const)[r.axis!], angle: r.axis === 'z' ? -(r.angle ?? 0) + 0 : r.angle } }) };
}
export const SHAPES = {
  cube: ['Cube', [0, 0, 0], [16, 16, 16]], slab: ['Dalle', [0, 0, 0], [16, 8, 16]], post: ['Poteau', [6, 0, 6], [10, 16, 10]], small: ['Petit cube', [4, 0, 4], [12, 8, 12]], plane: ['Plan', [0, 0, 8], [16, 16, 8]],
} as const;
export type Shape = keyof typeof SHAPES;
export function newElement(s: Shape, texture: string, count: number): ElementJson {
  const [name, from, to] = SHAPES[s], dirs: Dir[] = s === 'plane' ? ['north', 'south'] : DIRS;
  return { name: count ? `${name} ${count + 1}` : name, from: [...from], to: [...to], faces: Object.fromEntries(dirs.map((d) => [d, { texture }])) };
}
export const freeKey = (keys: Iterable<string>, base: string) => { const s = new Set(keys); if (!s.has(base)) return base; for (let i = 2; ; i++) if (!s.has(`${base}_${i}`)) return `${base}_${i}`; };
/** Variables de texture utilisables sur une face (la texture de particules n'est qu'un dernier recours). */
export const faceKeys = (t: Record<string, string>) => { const k = Object.keys(t).filter((x) => x !== 'particle'); return k.length ? k : Object.keys(t); };
export const ownTextures = (m: ModelJson) => Object.fromEntries(Object.entries(m.textures ?? {}).map(([k, v]) => [k, sprite(v)]));

/** JSON compact là où ça aide : les vecteurs tiennent sur une ligne. */
export const printModel = (m: ModelJson) => JSON.stringify(m, null, 2).replace(/\[\s+(-?[\d.e+-]+(?:,\s+-?[\d.e+-]+)*)\s+\]/g, (_, s: string) => `[${s.replace(/\s+/g, ' ')}]`);

/** Ce que le jeu refuserait, ou afficherait mal. */
export function modelIssues(path: string, m: ModelJson, textures: Record<string, string>, format: number, ownTexture: (p: string) => boolean): Issue[] {
  const out: Issue[] = [], r = rotRules(format), put = (level: Issue['level'], text: string) => { if (!out.some((i) => i.text === text)) out.push({ level, path, text }); };
  (m.elements ?? []).forEach((el, i) => {
    const n = el.name ? `« ${el.name} »` : `Élément ${i + 1}`, R = el.rotation;
    if ([...el.from, ...el.to].some((v) => v < LO || v > HI)) put('error', `${n} dépasse les limites du jeu (${LO} à ${HI}).`);
    if (el.from.some((v, k) => v > el.to[k])) put('warn', `${n} a une taille négative.`);
    if (R) {
      const a = R.axis ? [R.angle ?? 0] : [R.x ?? 0, R.y ?? 0, R.z ?? 0];
      if (!R.axis && !r.multi) put('error', `${n} tourne sur plusieurs axes : il faut Minecraft 1.21.11 ou plus.`);
      else if (a.some((v) => Math.abs(v) > r.max)) put('error', `${n} : l’angle doit rester entre -45° et 45° pour cette version.`);
      else if (r.step && a.some((v) => Math.abs(v % r.step) > 1e-6)) put('error', `${n} : cette version n’accepte que -45°, -22,5°, 0°, 22,5° et 45°.`);
    }
    for (const d of DIRS) {
      const f = el.faces[d];
      if (!f) continue;
      if (!resolveTexture(f.texture, textures)) put('error', `${n}, ${DIR_LABEL[d].toLowerCase()} : la texture « ${f.texture} » n’est pas définie.`);
      if (!inside(faceUV(el, d))) put('warn', `${n}, ${DIR_LABEL[d].toLowerCase()} : les UV sortent de la texture (0 à 16).`);
    }
  });
  // Depuis 1.19.3, seuls block/ et item/ rejoignent l'atlas sans réglage supplémentaire.
  for (const v of new Set(Object.values(textures))) if (!v.startsWith('#') && format >= 12 && ownTexture(texPath(v)) && !/:(block|item)\//.test(fullId(v))) put('warn', `La texture ${v} doit être rangée dans block/ ou item/ pour s’afficher en jeu.`);
  return out;
}
