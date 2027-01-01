import { describe, expect, it } from 'vitest';
import { add, DIRS, dot, elementQuads, len, mul, resolveModel, sub, type Dir, type ElementJson, type ModelJson, type Quad, type V3 } from '../../src/core/model';
import { convertFlat, editableModel, faceSize, faceUV, fitAngle, mirrorEl, modelIssues, moveEl, newElement, parseModel, printModel, rotRules, setSide, textureSignature, turnEl } from '../../src/core/modeledit';
import { buildLibrary, itemModels } from '../../src/core/library';
import { quadParams } from '../../src/core/surface';
import { fakeFiles } from '../fixture';

const files = fakeFiles(), get = (p: string) => (files[p] ? JSON.parse(new TextDecoder().decode(files[p])) : null);
const face = (rotation?: number, uv?: [number, number, number, number]) => ({ texture: '#a', ...(rotation && { rotation }), ...(uv && { uv }) });
const box = (p: Partial<ElementJson> = {}): ElementJson => ({ from: [1, 2, 3], to: [9, 8, 7], faces: { up: face(90, [0, 0, 4, 8]), down: face(0, [1, 2, 9, 6]), north: face(0, [0, 0, 8, 6]), south: face(180), east: face(270, [3, 3, 9, 7]), west: face() }, ...p });
const quads = (e: ElementJson) => elementQuads([e], { a: 'block/a' });
/** UV vue en un point de la surface. */
const uvAt = (qs: Quad[], p: V3, n: V3): [number, number] | null => {
  for (const q of qs) { if (dot(q.n, n) < 0.999 || Math.abs(dot(sub(p, q.o), q.n)) > 1e-6) continue; const [s, t] = quadParams(q, p); if (s < -1e-6 || t < -1e-6 || s > 1 + 1e-6 || t > 1 + 1e-6) continue; return [q.uv[0] + (q.uv[2] - q.uv[0]) * s, q.uv[1] + (q.uv[3] - q.uv[1]) * t]; }
  return null;
};
const same = (a: ElementJson, b: ElementJson, f: (p: V3) => V3) => {
  const A = quads(a), B = quads(b), z = f([0, 0, 0]);
  expect(B).toHaveLength(A.length);
  for (const q of A) for (const [s, t] of [[0.1, 0.2], [0.8, 0.3], [0.4, 0.9]]) {
    const r = uvAt(B, f(add(q.o, add(mul(q.eu, s), mul(q.ev, t)))), sub(f(q.n), z));
    expect(r, `face ${q.dir}`).not.toBeNull();
    expect(r![0]).toBeCloseTo(q.uv[0] + (q.uv[2] - q.uv[0]) * s, 5);
    expect(r![1]).toBeCloseTo(q.uv[1] + (q.uv[3] - q.uv[1]) * t, 5);
  }
};
const ROT: (ElementJson['rotation'] | undefined)[] = [undefined, { origin: [4, 5, 6], axis: 'x', angle: 22.5 }, { origin: [4, 5, 6], axis: 'y', angle: -45, rescale: true }, { origin: [2, 0, 1], axis: 'z', angle: 30 }];

describe('Édition des éléments', () => {
  it('le miroir garde chaque pixel en face de son reflet', () => { for (const rotation of [...ROT, { origin: [4, 5, 6] as V3, x: 20, y: 30, z: -10 }]) for (const i of [0, 1, 2] as const) same(box({ rotation }), mirrorEl(box({ rotation }), i), (p) => p.map((v, k) => (k === i ? 16 - v : v)) as V3); });
  it('deux miroirs reviennent au départ', () => { for (const i of [0, 1, 2] as const) { const a = mirrorEl(box(), i); expect(mirrorEl(mirrorEl(a, i), i)).toEqual(a); } });
  it('le quart de tour emmène chaque pixel avec lui', () => { for (const rotation of ROT) same(box({ rotation }), turnEl(box({ rotation }))!, ([x, y, z]) => [16 - z, y, x]); expect(turnEl(box({ rotation: { x: 10, y: 0, z: 0 } }))).toBeNull(); });
  it('déplacer ne fait pas glisser la texture et emporte le pivot', () => { const e = box({ rotation: ROT[1] }); same(e, moveEl(e, [3, 1, -2]), (p) => add(p, [3, 1, -2])); });
  it('reste dans les limites du jeu', () => { const e = moveEl(box(), [999, -999, 0]); expect([e.to[0], e.from[1], e.from[2]]).toEqual([32, -16, 3]); expect(sub(e.to, e.from)).toEqual([8, 6, 4]); expect(setSide(box(), 'up', 99).to[1]).toBe(32); expect(setSide(box(), 'up', -5).to[1]).toBe(2); });
  it('étirer une face à l’échelle 1 garde la taille des pixels et des UV valides', () => { const e = setSide(box(), 'up', 20); for (const d of DIRS) { const u = faceUV(e, d), [w, h] = faceSize(e, d); expect(u.every((v) => v >= 0 && v <= 16), d).toBe(true); if (d === 'north') expect([u[2] - u[0], u[3] - u[1]]).toEqual([w, Math.min(16, h)]); } });
  it('les nouvelles formes sont valides', () => { for (const s of ['cube', 'slab', 'post', 'small', 'plane'] as const) { const q = quads(newElement(s, '#a', 0)); expect(q).toHaveLength(s === 'plane' ? 2 : 6); expect(q.every((k) => len(k.eu) > 0 && len(k.ev) > 0)).toBe(true); } });
});
describe('Règles de rotation par version', () => {
  it('suit les limites relevées dans le jeu', () => { expect(fitAngle(30, rotRules(55))).toBe(22.5); expect(fitAngle(80, rotRules(55))).toBe(45); expect(fitAngle(30, rotRules(63))).toBe(30); expect(fitAngle(80, rotRules(69))).toBe(45); expect(fitAngle(80, rotRules(75))).toBe(80); });
  it('signale ce que la version refuserait', () => { const m = (rotation: ElementJson['rotation']): ModelJson => ({ elements: [box({ rotation })] }), n = (r: ElementJson['rotation'], f: number) => modelIssues('m', m(r), { a: 'block/a' }, f, () => false).filter((i) => i.level === 'error').length; expect([n({ axis: 'x', angle: 30 }, 55), n({ axis: 'x', angle: 30 }, 63), n({ axis: 'x', angle: 60 }, 63), n({ axis: 'x', angle: 60 }, 75), n({ x: 10, y: 5, z: 0 }, 69), n({ x: 10, y: 5, z: 0 }, 75)]).toEqual([1, 0, 1, 0, 1, 0]); });
  it('signale limites, UV et textures inconnues', () => { const t = modelIssues('m', { elements: [{ from: [0, 0, 0], to: [40, 16, 16], faces: { up: { texture: '#zzz', uv: [0, 0, 20, 16] } } }] }, { a: 'entity/x' }, 34, () => true).map((i) => i.text).join(' '); expect(t).toContain('dépasse'); expect(t).toContain('#zzz'); expect(t).toContain('UV'); expect(t).toContain('entity/x'); });
});
describe('Modèles modifiables', () => {
  it('copie les éléments hérités sans changer le rendu ni le parent', () => { const id = 'minecraft:block/dirt', own = get('assets/minecraft/models/block/dirt.json'), m = editableModel(id, get, own), r = resolveModel(id, (p) => (p.endsWith('block/dirt.json') ? m : get(p)))!, o = resolveModel(id, get)!; expect(m.parent).toBe('minecraft:block/cube_all'); expect(elementQuads(r.elements!, r.textures)).toEqual(elementQuads(o.elements!, o.textures)); expect(own.elements).toBeUndefined(); });
  it('convertit un objet plat en volume, encore trouvé par la bibliothèque', () => { const id = 'minecraft:item/apple', m = convertFlat(id, get, get('assets/minecraft/models/item/apple.json')); expect(m.parent).toBeUndefined(); const g = (p: string) => (p === 'assets/minecraft/models/item/apple.json' ? m : get(p)), r = resolveModel(id, g)!; expect(r.generated).toBe(false); expect(elementQuads(r.elements!, r.textures).map((q) => q.tex)).toEqual(Array(2).fill('assets/minecraft/textures/item/apple.png')); const lib = buildLibrary(Object.keys(files), g, {}); expect(lib.find((k) => k.key === 'item:minecraft:apple')?.textures).toEqual(['assets/minecraft/textures/item/apple.png']); });
  it('liste tous les modèles d’un objet', () => { const def = { model: { type: 'condition', on_true: { type: 'model', model: 'item/b' }, on_false: { type: 'model', model: 'item/a' } } }; expect(itemModels('x:y', (p) => (p.includes('/items/') ? def : null))).toEqual(['item/a', 'item/b']); });
  it('relit ce qu’il écrit et refuse le JSON bancal', () => {
    const m: ModelJson = { textures: { a: 'block/a' }, elements: [box({ rotation: ROT[1] })], credit: 'Blockbench' }, t = printModel(m);
    expect(parseModel(t)).toEqual(m); expect(t).toContain('"from": [1, 2, 3]');
    for (const [s, e] of [['{', /JSON invalide/], ['[]', /objet JSON/], ['{"elements":[{"from":[0,0],"to":[1,1,1]}]}', /« from »/], ['{"elements":[{"from":[0,0,0],"to":[1,1,1],"faces":{"haut":{"texture":"#a"}}}]}', /face inconnue/], ['{"elements":[{"from":[0,0,0],"to":[1,1,1],"faces":{"up":{"texture":"#a","rotation":45}}}]}', /0, 90, 180/], ['{"textures":{"a":3}}', /texture/]] as const) expect(() => parseModel(s)).toThrow(e);
  });
  it('sait quand la liste des textures a changé', () => { const a: ModelJson = { textures: { a: 'x' }, elements: [box()] }; expect(textureSignature({ ...a, elements: [moveEl(box(), [1, 0, 0])] })).toBe(textureSignature(a)); expect(textureSignature({ ...a, textures: { a: 'y' } })).not.toBe(textureSignature(a)); });
  it('garde les côtés nommés comme le jeu après un miroir', () => { const e = box({ faces: { north: { texture: '#a', cullface: 'north' } } }); expect((Object.keys(mirrorEl(e, 2).faces) as Dir[])).toEqual(['south']); expect(mirrorEl(e, 2).faces.south!.cullface).toBe('south'); });
});
