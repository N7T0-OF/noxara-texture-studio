import { describe, expect, it } from 'vitest';
import { DEFAULT_BRUSHES, type Brush } from '../../src/core/brush';
import { entityQuads, entityTemplate } from '../../src/core/entity';
import { frName } from '../../src/core/frnames';
import { buildLibrary, categorize, itemModelRef } from '../../src/core/library';
import { cubeQuads, defaultState, DIR_N, dot, elementQuads, itemQuads, resolveModel, rotateState, splitFaces, stateModels, stateProps, type BlockStateJson, type Model, type V3 } from '../../src/core/model';
import { buildMcmeta, checkJson, checkModel, checkPath, packRoot, readMcmeta, slug } from '../../src/core/pack';
import { contentRect, getPx, newBuf, type Buf } from '../../src/core/pixels';
import { decodePNG } from '../../src/core/png';
import { Stroke } from '../../src/core/stroke';
import { dab3D, hitFrame, mirrorFrame, pick, quadNormal, texelToWorld, walk3D, type TexInfo } from '../../src/core/surface';
import { indexArchive, readFormat, usableVersions } from '../../src/core/vanilla';
import { fakeJar } from '../fixture';

const { index, bin } = indexArchive(fakeJar(), '1.21.1');
const get = (p: string) => (index.json[p] ? JSON.parse(index.json[p]) : null);
const brush = (id: string, p: Partial<Brush> = {}): Brush => ({ ...DEFAULT_BRUSHES.find((b) => b.id === id)!, ...p });
const state = (b: string) => get(`assets/minecraft/blockstates/${b}.json`) as BlockStateJson;

describe('Archive Vanilla', () => {
  it('indexe textures, dimensions, modèles, langue et format, sans les classes', () => { expect(index.format).toEqual({ major: 34, minor: 0 }); const t = index.textures['assets/minecraft/textures/block/magma.png']; expect([t[2], t[3]]).toEqual([16, 48]); expect(decodePNG(bin.subarray(t[0], t[0] + t[1])).h).toBe(48); expect(index.lang['block.minecraft.dirt']).toBe('Dirt'); expect(JSON.stringify(index)).not.toContain('Main.class'); });
  it('comprend les trois écritures du format', () => { expect(readFormat('{"pack_version":4}')).toEqual({ major: 4, minor: 0 }); expect(readFormat('{"pack_version":{"resource":15}}')!.major).toBe(15); expect(readFormat('{"pack_version":{"resource_major":75,"resource_minor":2}}')).toEqual({ major: 75, minor: 2 }); });
  it('filtre les versions utilisables', () => { const v = (id: string, type: string, releaseTime: string) => ({ id, type, url: '', releaseTime }); const m = { versions: [v('26.1', 'release', '2026-03-01'), v('26w01a', 'snapshot', '2026-01-01'), v('1.12.2', 'release', '2017-09-18')] }; expect(usableVersions(m, false).map((k) => k.id)).toEqual(['26.1']); expect(usableVersions(m, true)).toHaveLength(2); });
  it('refuse une archive sans texture', () => expect(() => indexArchive(new Uint8Array([80, 75, 5, 6, ...Array(18).fill(0)]), 'x')).toThrow(/texture/));
});
describe('Modèles', () => {
  it('hérite des parents et résout les variables', () => { const r = resolveModel('minecraft:block/dirt', get)!, q = elementQuads(r.elements!, r.textures); expect(q).toHaveLength(6); expect(new Set(q.map((k) => k.tex))).toEqual(new Set(['assets/minecraft/textures/block/dirt.png'])); });
  it('chaque face a une normale sortante cohérente avec ses UV', () => { for (const q of cubeQuads('assets/minecraft/textures/block/dirt.png')) { expect(q.n).toEqual(DIR_N[q.dir!]); expect(dot(quadNormal(q), q.n)).toBeCloseTo(1); } });
  it('oriente le haut de la texture vers le haut du bloc sur les côtés', () => { for (const q of cubeQuads('assets/minecraft/textures/block/a.png').filter((k) => !['up', 'down'].includes(k.dir!))) expect(texelToWorld(q, 8, 0, { w: 16, h: 16, oy: 0 })[1]).toBe(16); });
  it('rotation de face : quatre quarts de tour reviennent au départ', () => { const q = (rotation: number) => elementQuads([{ from: [0, 0, 0], to: [16, 16, 16], faces: { north: { texture: '#a', rotation } } }], { a: 'x:y' })[0]; expect(q(360).o).toEqual(q(0).o); expect(q(180).o).toEqual([0, 0, 0]); expect(new Set([0, 90, 180, 270].map((r) => q(r).o.join())).size).toBe(4); });
  it('tourne un état de bloc : y=90 amène le nord à l’est', () => { const q = rotateState(cubeQuads('assets/minecraft/textures/block/a.png'), 0, 90).find((k) => k.dir === 'north')!; expect(q.n.map(Math.round)).toEqual([1, 0, 0]); });
  it('uvlock garde la texture alignée sur le monde', () => { const els = resolveModel('block/oak_fence_side', get)!, q = rotateState(elementQuads(els.elements!, els.textures), 0, 90, 0, true).find((k) => k.dir === 'up')!; expect(q.uv.map((k) => k * 16)).toEqual([7, 7, 16, 9]); });
  it('états : variantes et multipart', () => { expect(stateProps(state('grass_block'))).toEqual({ snowy: ['false', 'true'] }); expect(stateModels(state('grass_block'), { snowy: 'true' })[0].model).toBe('minecraft:block/dirt'); const f = state('oak_fence'), d = defaultState(f); expect(d).toEqual({ north: 'true', east: 'false' }); expect(stateModels(f, d)).toHaveLength(2); expect(stateModels(f, { north: 'true', east: 'true' })).toHaveLength(3); const or: BlockStateJson = { multipart: [{ when: { OR: [{ a: '1|2' }, { b: 'x' }] }, apply: { model: 'm' } }] }; expect(stateModels(or, { a: '2', b: 'y' })).toHaveLength(1); expect(stateModels(or, { a: '3', b: 'y' })).toHaveLength(0); });
  it('extrude un objet : deux faces et des tranches sur le contour seulement', () => { const o = (x: number, y: number) => x === 1 && y === 1; const q = itemQuads(['t'], () => ({ w: 3, h: 3, opaque: o })); expect(q).toHaveLength(6); });
  it('faces indépendantes : six textures, UV et teinte conservées', () => { const s = splitFaces('minecraft:dirt', resolveModel('block/dirt', get)!)!; expect(s.copies).toHaveLength(6); expect(s.model.textures!.north).toBe('minecraft:block/dirt_north'); const g = splitFaces('minecraft:grass_block', resolveModel('block/grass_block', get)!)!; expect(g.copies).toHaveLength(10); expect(g.model.elements![1].faces.north).toMatchObject({ texture: '#north_2', tintindex: 0 }); });
  it('définitions d’objets récentes', () => expect(itemModelRef({ type: 'minecraft:select', cases: [{ when: 'a', model: { type: 'minecraft:model', model: 'x:a' } }], fallback: { type: 'minecraft:model', model: 'x:b' } })).toBe('x:b'));
});
describe('Peinture 3D', () => {
  const world = (quads = cubeQuads('assets/minecraft/textures/block/a.png'), w = 16, h = 16) => {
    const m: Model = { kind: 'block', quads }, bufs = new Map<string, Buf>();
    const buf = (p: string) => { if (!bufs.has(p)) bufs.set(p, newBuf(w, h)); return bufs.get(p)!; };
    const tex = (): TexInfo => ({ w, h, oy: 0 });
    return { m, buf, tex, stroke: (b: Brush) => new Stroke(b, [255, 0, 0, 255], false, (path) => ({ path, buf: buf(path), alphaLock: false, isMask: false })) };
  };
  const six = () => cubeQuads('assets/minecraft/textures/block/a.png').map((q) => ({ ...q, tex: q.dir! }));
  it('convertit pointeur → face → texel, sur les six faces', () => {
    const { m, tex } = world(six());
    for (const q of m.quads) for (const [x, y] of [[0, 0], [15, 0], [3, 9], [15, 15]]) { const p = texelToWorld(q, x + 0.5, y + 0.5, tex()), o = p.map((v, i) => v + q.n[i] * 50) as V3, h = pick(m, o, q.n.map((v) => -v) as V3, tex)!; expect(h.quad.dir).toBe(q.dir); expect([Math.floor(h.x), Math.floor(h.y)]).toEqual([x, y]); }
  });
  it('rate le bloc quand le rayon passe à côté et ignore les faces arrière', () => { const { m, tex } = world(); expect(pick(m, [40, 40, 50], [0, 0, -1], tex)).toBeNull(); expect(pick(m, [8, 8, 50], [0, 0, -1], tex)!.quad.dir).toBe('south'); });
  it('le crayon 1 px ne peint que le texel visé, même au bord', () => { const { m, tex, stroke, buf } = world(six()), b = brush('pixel'), s = stroke(b), h = pick(m, [15.5, 15.5, 50], [0, 0, -1], tex)!; dab3D(s, m, hitFrame(h, tex(), b, 1), tex, 1); s.flush(); expect(contentRect(buf('south'))).toEqual({ x: 15, y: 0, w: 1, h: 1 }); for (const d of ['east', 'up', 'north']) expect(contentRect(buf(d))).toBeNull(); });
  it('un gros pinceau se replie sur les faces voisines sans couture', () => {
    const { m, tex, stroke, buf } = world(six()), b = brush('pixel', { size: 5 }), s = stroke(b), h = pick(m, [15.5, 8.5, 50], [0, 0, -1], tex)!;
    dab3D(s, m, hitFrame(h, tex(), b, 1), tex, 1); s.flush();
    expect(contentRect(buf('south'))).toEqual({ x: 13, y: 5, w: 3, h: 5 }); // 3 colonnes au sud…
    expect(contentRect(buf('east'))).toEqual({ x: 0, y: 5, w: 2, h: 5 });   // …et les 2 restantes à l'est
    expect(contentRect(buf('north'))).toBeNull();
  });
  it('une empreinte au coin touche exactement trois faces', () => { const { m, tex, stroke, buf } = world(six()), b = brush('classic', { size: 8, pressureSize: false }), s = stroke(b), h = pick(m, [15, 15, 50], [0, 0, -1], tex)!; dab3D(s, m, hitFrame(h, tex(), b, 1), tex, 1); s.flush(); expect(['south', 'east', 'up', 'north', 'west', 'down'].filter((d) => contentRect(buf(d)))).toEqual(['south', 'east', 'up']); });
  it('un trait continu passe du sud à l’est sans trou', () => {
    const { m, tex, stroke, buf } = world(six()), b = brush('pixel'), s = stroke(b), k = Math.SQRT1_2;
    // Caméra orthographique face à l'arête sud-est, le trait balaie l'écran horizontalement.
    const ray = (x: number): { o: V3; d: V3 } => ({ o: [8 + k * 60 + (x - 100) * 0.1 * k, 8.5, 8 + k * 60 - (x - 100) * 0.1 * k], d: [-k, 0, -k] });
    walk3D(s, m, { x: -20, y: 0, p: 1 }, { x: 220, y: 0, p: 1 }, ray, 10, tex, undefined, [], true); s.flush();
    for (const d of ['south', 'east']) expect(contentRect(buf(d))).toEqual({ x: 0, y: 7, w: 16, h: 1 }); for (const d of ['south', 'east']) for (let x = 0; x < 16; x++) expect(getPx(buf(d), x, 7)[3]).toBe(255);
  });
  it('les deux vues écrivent dans le même tampon', () => { const { m, tex, stroke, buf } = world(), b = brush('pixel'), s = stroke(b), h = pick(m, [3.5, 12.5, 50], [0, 0, -1], tex)!; dab3D(s, m, hitFrame(h, tex(), b, 1), tex, 1); s.dab2D('a', 0, 0, 1); s.dab2D(h.quad.tex, 9.5, 9.5, 1); s.flush(); const t = buf(h.quad.tex); expect(getPx(t, 3, 3)[3]).toBe(255); expect(getPx(t, 9, 9)[3]).toBe(255); });
  it('résolutions non carrées, HD et image d’animation', () => { const { m, tex } = world(six(), 64, 128); const h = pick(m, [8, 8, 50], [0, 0, -1], tex)!; expect([h.x, h.y]).toEqual([32, 64]); const a = pick(m, [8, 12, 50], [0, 0, -1], () => ({ w: 16, h: 16, oy: 32 }))!; expect(a.y).toBe(36); });
  it('symétrie du modèle', () => { const { m, tex, stroke, buf } = world(six()), b = brush('pixel'), s = stroke(b), f = hitFrame(pick(m, [2.5, 4.5, 50], [0, 0, -1], tex)!, tex(), b, 1); dab3D(s, m, f, tex, 1); dab3D(s, m, mirrorFrame(f, 0), tex, 1); dab3D(s, m, mirrorFrame(f, 2), tex, 1); s.flush(); expect(getPx(buf('south'), 2, 11)[3]).toBe(255); expect(getPx(buf('south'), 13, 11)[3]).toBe(255); expect(getPx(buf('north'), 13, 11)[3]).toBe(255); });
  it('faces superposées : la texture active l’emporte, l’autre reste intacte', () => { const r = resolveModel('block/grass_block', get)!, { m, tex, stroke, buf } = world(elementQuads(r.elements!, r.textures)), side = 'assets/minecraft/textures/block/grass_block_side.png', over = side.replace('side', 'side_overlay'), b = brush('pixel', { size: 3 }); expect(pick(m, [8, 8, 50], [0, 0, -1], tex)!.quad.tex).toBe(side); const h = pick(m, [8.5, 8.5, 50], [0, 0, -1], tex, over)!; expect(h.quad.tex).toBe(over); const s = stroke(b); dab3D(s, m, hitFrame(h, tex(), b, 1), tex, 1, over); s.flush(); expect(contentRect(buf(over))).not.toBeNull(); expect(contentRect(buf(side))).toBeNull(); });
});
describe('Entités', () => {
  it('reconnaît les fichiers de plusieurs générations du jeu', () => { expect(['entity/pig/pig.png', 'entity/pig/temperate_pig.png', 'entity/pig/pig_temperate.png', 'entity/pig/pig_cold_baby.png', 'entity/player/slim/alex.png', 'models/armor/iron_layer_2.png', 'entity/equipment/humanoid/iron.png', 'entity/ghast/ghast.png'].map(entityTemplate)).toEqual(['pig', 'pig', 'pig', null, 'slim', 'leggings', 'armor', null]); });
  it('normales sortantes, UV dans la texture, pieds au sol', () => { for (const [p, w, h] of [['entity/pig/pig.png', 64, 32], ['entity/player/wide/steve.png', 64, 64], ['entity/creeper/creeper.png', 64, 32], ['entity/spider/spider.png', 64, 32], ['entity/villager/villager.png', 64, 64], ['entity/iron_golem/iron_golem.png', 128, 128], ['entity/chest/normal.png', 64, 64]] as const) { const q = entityQuads(p, w, h)!; expect(q.length).toBeGreaterThan(5); let low = Infinity; for (const k of q) { expect(Math.abs(dot(quadNormal(k), k.n))).toBeCloseTo(1); for (const u of k.uv) { expect(u).toBeGreaterThanOrEqual(0); expect(u).toBeLessThanOrEqual(1); } low = Math.min(low, k.o[1], k.o[1] + k.eu[1] + k.ev[1]); } expect(low).toBeGreaterThan(-1.6); expect(low).toBeLessThan(8.1); } });
  it('le visage regarde vers l’avant et n’est pas inversé', () => { const q = entityQuads('entity/creeper/creeper.png', 64, 32)!.find((k) => k.part === 'Tête · avant')!; expect(q.n).toEqual([0, 0, -1].map((v) => expect.closeTo(v))); expect(q.ev[1]).toBeLessThan(0); expect(q.eu[0]).toBeLessThan(0); });
});
describe('Bibliothèque', () => {
  const lib = buildLibrary([...Object.keys(index.textures), ...Object.keys(index.json)], get, index.lang), by = (k: string) => lib.find((r) => r.key === k);
  it('range et nomme les ressources', () => { expect(by('block:minecraft:dirt')).toMatchObject({ name: 'Terre', category: 'blocks' }); expect(by('item:minecraft:diamond_sword')).toMatchObject({ name: 'Épée en diamant', category: 'weapons' }); expect(by('block:minecraft:grass_block')!.textures).toHaveLength(4); expect(by('item:minecraft:dirt')).toBeUndefined(); expect(by('tex:assets/minecraft/textures/entity/pig/pig.png')!.category).toBe('animals'); expect(by('block:minecraft:dirt')!.search).toContain('dirt'); });
  it('catégories par chemin', () => { const c = (p: string) => categorize(`assets/minecraft/textures/${p}.png`); expect(['item/iron_pickaxe', 'item/bow', 'item/iron_boots', 'entity/zombie/zombie', 'particle/flame', 'gui/icons', 'environment/clouds', 'painting/kebab', 'entity/equipment/humanoid/iron'].map(c)).toEqual(['tools', 'weapons', 'armor', 'entities', 'particles', 'gui', 'environment', 'misc', 'armor']); });
  it('noms français composés', () => { expect(['Oak Planks', 'Red Wool', 'Iron Ore', 'Deepslate Gold Ore', 'Block of Gold', 'Golden Axe', 'Gold Ingot', 'Stone Brick Stairs', 'Frobnicator'].map(frName)).toEqual(['Planches de chêne', 'Laine rouge', 'Minerai de fer', 'Minerai des abîmes d’or', 'Bloc d’or', 'Hache en or', 'Lingot d’or', 'Escalier en pierre taillée', null]); });
});
describe('Métadonnées et vérifications', () => {
  const m = (o: string | null, major: number, description = 'D') => JSON.parse(buildMcmeta(o, { description, format: { major, minor: 0 } }));
  it('ancien et nouveau schéma de pack.mcmeta', () => { expect(m(null, 34)).toEqual({ pack: { description: 'D', pack_format: 34 } }); expect(m(null, 75)).toEqual({ pack: { description: 'D', min_format: 75, max_format: 75 } }); });
  it('élargit la plage d’un pack importé et garde ses autres sections', () => { const r = m('{"pack":{"pack_format":15,"description":"x","supported_formats":[15,18]},"overlays":{"entries":[]}}', 34); expect(r.overlays).toEqual({ entries: [] }); expect(r.pack).toEqual({ description: 'D', pack_format: 34, supported_formats: { min_inclusive: 15, max_inclusive: 34 } }); const n = m('{"pack":{"pack_format":34,"description":"x"}}', 75).pack; expect(n).toMatchObject({ min_format: 34, max_format: 75 }); expect(n.pack_format).toBeDefined(); });
  it('lit tous les schémas', () => { expect(readMcmeta('{"pack":{"description":[{"text":"a"},"b"],"min_format":[69,0],"max_format":75}}')).toEqual({ description: 'ab', min: 69, max: 75 }); expect(readMcmeta('{')).toBeNull(); });
  it('trouve la racine du pack', () => { expect(packRoot(['Mon Pack/pack.mcmeta', 'Mon Pack/assets/minecraft/a.png'])).toBe('Mon Pack/'); expect(packRoot(['pack.mcmeta', 'assets/x/y'])).toBe(''); expect(packRoot(['X/assets/minecraft/a.png'])).toBe('X/'); expect(packRoot(['assets/minecraft/a.png'])).toBe(''); });
  it('détecte noms, JSON et références cassés', () => { expect(checkPath('assets/minecraft/textures/block/Ma Terre.png')?.level).toBe('error'); expect(checkPath('assets/minecraft/textures/block/dirt.png')).toBeNull(); expect(checkJson('a', '{')?.level).toBe('error'); expect(checkModel('a', { parent: 'block/nope', textures: { all: 'block/zip', k: '#all' } }, () => false)).toHaveLength(2); expect(slug('Été à la mer !')).toBe('Ete_a_la_mer'); });
});

describe('Blocs dessinés en code et noms', () => {
  it('montre la vraie texture d’une tête et écarte les modèles sans éléments', () => {
    const e = (p: string, v: object) => ({ [`assets/minecraft/${p}.json`]: v });
    const json: Record<string, object> = {
      ...e('blockstates/skeleton_skull', { variants: { '': { model: 'block/skull' } } }), ...e('models/block/skull', { textures: { particle: 'block/soul_sand' } }),
      ...e('blockstates/end_portal', { variants: { '': { model: 'block/end_portal' } } }), ...e('models/block/end_portal', { textures: { particle: 'block/obsidian' } }),
    };
    const T = 'assets/minecraft/textures/', skin = `${T}entity/skeleton/skeleton.png`;
    const lib = buildLibrary([...Object.keys(json), skin, `${T}block/soul_sand.png`, `${T}block/obsidian.png`], (p) => json[p] ?? null, {});
    expect(lib.find((r) => r.key === 'block:minecraft:skeleton_skull')?.textures).toEqual([skin]);
    expect(lib.some((r) => r.key === 'block:minecraft:end_portal')).toBe(false);
    expect(lib.some((r) => r.id === `${T}block/obsidian.png`)).toBe(true);
  });
  it.each([['Waxed Oxidized Copper Door', 'Porte en cuivre (oxydé, ciré)'], ['Polished Andesite Stairs', 'Escalier en andésite polie'], ['Cow Spawn Egg', 'Œuf d’apparition de vache'], ['Block of Raw Gold', 'Bloc d’or brut'], ['Warped Door', 'Porte biscornue'], ['Dead Tube Coral', 'Corail tube (mort)'], ['Zorglub', null]])('%s', (en, fr) => expect(frName(en)).toBe(fr));
});
