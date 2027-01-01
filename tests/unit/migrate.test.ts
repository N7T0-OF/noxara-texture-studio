import { describe, expect, it } from 'vitest';
import { analyse, fingerprint, guessMove, mergeable, mergeJson } from '../../src/core/migrate';
import { indexFiles, type VanillaIndex } from '../../src/core/vanilla';
import { fakeFiles, tex } from '../fixture';

const T = 'assets/minecraft/textures/', M = 'assets/minecraft/models/', S = 'assets/minecraft/blockstates/';
const ver = (fn?: (f: Record<string, Uint8Array>) => void, format = 34): VanillaIndex => { const f = fakeFiles({ id: 'x', name: 'x', pack_version: { resource: format, data: 1 } }); fn?.(f); return indexFiles(f, 'x').index; };
const img = tex(16, 16, () => [1, 2, 3, 255]);
describe('Changement de version', () => {
  it('même version : tout reste compatible', () => { const v = ver(), r = analyse([{ path: `${T}block/dirt.png` }, { path: `${T}block/a_moi.png` }], v, v); expect(r).toMatchObject({ ok: 1, custom: 1, moves: [], issues: [], added: 0, removed: 0 }); });
  it('propose les emplacements renommés, sans inventer', () => {
    const old = ver((f) => { f[`${T}block/grass.png`] = img; }), neu = ver((f) => { f[`${T}block/short_grass.png`] = img; });
    expect(guessMove(`${T}block/grass.png`, old, neu)).toMatchObject({ to: `${T}block/short_grass.png` });
    expect(guessMove(`${T}blocks/dirt.png`, null, neu)).toMatchObject({ to: `${T}block/dirt.png` });
    expect(guessMove(`${T}block/inconnu.png`, old, neu)).toBeNull();
    expect(analyse([{ path: `${T}block/grass.png` }], old, neu).moves).toHaveLength(1);
  });
  it('n’écrase jamais un fichier déjà présent à la destination', () => { const old = ver((f) => { f[`${T}block/grass.png`] = img; }), neu = ver((f) => { f[`${T}block/short_grass.png`] = img; }), r = analyse([{ path: `${T}block/grass.png` }, { path: `${T}block/short_grass.png` }], old, neu); expect(r.moves).toEqual([]); expect(r.issues[0]).toMatchObject({ level: 'info', path: `${T}block/grass.png` }); });
  it('signale ressource retirée, rapport de taille changé et parent disparu', () => {
    const old = ver(), neu = ver((f) => { delete f[`${T}block/magma.png`]; f[`${T}block/stone.png`] = tex(16, 32, () => [0, 0, 0, 255]); delete f[`${M}block/cube_all.json`]; });
    const model = JSON.stringify({ parent: 'minecraft:block/cube_all', textures: { all: 'minecraft:block/dirt' } }), r = analyse([{ path: `${T}block/magma.png` }, { path: `${T}block/stone.png` }, { path: `${M}block/dirt.json`, json: model }, { path: `${S}dirt.json`, json: '{"variants":{"":{"model":"minecraft:block/cube_all"}}}' }], old, neu), by = (p: string) => r.issues.filter((i) => i.path === p).map((i) => i.level);
    expect(by(`${T}block/magma.png`)).toEqual(['warn']);
    expect(by(`${T}block/stone.png`)).toEqual(['warn']);
    expect(by(`${M}block/dirt.json`)).toContain('error');
    expect(by(`${S}dirt.json`)).toContain('error');
    expect(r.issues[0].level).toBe('error');
  });
  it('ne répète pas un défaut qui existait déjà, et voit les rotations devenues interdites', () => {
    const el = { from: [0, 0, 0], to: [16, 16, 16], rotation: { origin: [8, 8, 8], axis: 'y', angle: 30 }, faces: { up: { texture: '#a' } } }, json = JSON.stringify({ textures: { a: 'block/dirt', b: 'block/manque' }, elements: [el] }), p = `${M}block/x.json`;
    const down = analyse([{ path: p, json }], ver(undefined, 70), ver(undefined, 34)), same = analyse([{ path: p, json }], ver(undefined, 70), ver(undefined, 70));
    expect(same.issues).toEqual([]);
    expect(down.issues).toHaveLength(1);
    expect(down.issues[0].text).not.toContain('manque');
  });
});
describe('Fusion de packs', () => {
  it('réunit les entrées, le second pack gagne', () => { expect(mergeable('assets/a/lang/fr_fr.json')).toBe(true); expect(mergeable('assets/a/models/block/x.json')).toBe(false); expect(JSON.parse(mergeJson('{"a":1,"b":2}', '{"b":3,"c":4}'))).toEqual({ a: 1, b: 3, c: 4 }); });
  it('additionne les sources d’un atlas sans doublon', () => { expect(JSON.parse(mergeJson('{"sources":[{"x":1},{"y":2}]}', '{"sources":[{"y":2},{"z":3}]}')).sources).toEqual([{ y: 2 }, { z: 3 }, { x: 1 }]); });
  it('reconnaît deux fichiers identiques', () => { expect(fingerprint(img)).toBe(fingerprint(img.slice())); const o = img.slice(); o[20] ^= 1; expect(fingerprint(o)).not.toBe(fingerprint(img)); });
});
