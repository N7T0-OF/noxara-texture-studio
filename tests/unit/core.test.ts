import { describe, expect, it } from 'vitest';
import { adjustBuf, NO_ADJUST } from '../../src/core/ops';
import { deflateSync, zlibSync } from 'fflate';
import { editFrames, frameAt, frameSize, parseAnim, writeAnim } from '../../src/core/animation';
import { BLEND_MODES, blendPixel, type BlendMode } from '../../src/core/blend';
import { DEFAULT_BRUSHES, parseBrushes, type Brush } from '../../src/core/brush';
import { History } from '../../src/core/history';
import { addLayer, applyMask, composite, compositeRect, duplicateLayer, groupLayer, isLocked, makeLayer, mergeDown, mergeGroup, moveLayer, newDoc, newMask, patchLayer, removeLayer, ungroup } from '../../src/core/layers';
import { checkSize, combineSel, flipBuf, floodMask, gradientColor, liftSelection, polySel, rectSel, renderFloat, resizeBuf, shiftBuf } from '../../src/core/ops';
import { contentRect, filledBuf, fullRect, getPx, hashBuf, hexToRgb, hsvToRgb, newBuf, rgbToHsv, setPx, type RGBA } from '../../src/core/pixels';
import { decodePNG, encodePNG, pngSize } from '../../src/core/png';
import { Stroke, walk2D } from '../../src/core/stroke';
import { safePath, ZipReader, ZipWriter, utf8, text } from '../../src/core/zip';

const RED: RGBA = [255, 0, 0, 255], BLUE: RGBA = [0, 0, 255, 255];
const brush = (id: string, p: Partial<Brush> = {}): Brush => ({ ...DEFAULT_BRUSHES.find((b) => b.id === id)!, ...p });
const rnd = (w: number, h: number) => { const b = newBuf(w, h); for (let i = 0; i < b.data.length; i++) b.data[i] = (i * 73 + (i >> 3) * 31) & 255; return b; };

describe('PNG', () => {
  it('aller-retour sans perte, couleurs sous alpha nul comprises', () => { const b = rnd(37, 21); const d = decodePNG(encodePNG(b)); expect([d.w, d.h]).toEqual([37, 21]); expect(d.data).toEqual(b.data); });
  it('lit la taille sans décoder', () => expect(pngSize(encodePNG(newBuf(64, 32)))).toEqual({ w: 64, h: 32 }));
  const raw = (ihdr: number[], chunks: [string, Uint8Array][]) => {
    const out = [137, 80, 78, 71, 13, 10, 26, 10], put = (n: string, d: Uint8Array) => out.push(d.length >>> 24, (d.length >> 16) & 255, (d.length >> 8) & 255, d.length & 255, ...[...n].map((c) => c.charCodeAt(0)), ...d, 0, 0, 0, 0);
    put('IHDR', new Uint8Array([0, 0, 0, ihdr[0], 0, 0, 0, ihdr[1], ihdr[2], ihdr[3], 0, 0, ihdr[4] ?? 0]));
    chunks.forEach(([n, d]) => put(n, d)); put('IEND', new Uint8Array());
    return new Uint8Array(out);
  };
  it('palette 2 bits avec transparence', () => { const d = decodePNG(raw([4, 1, 2, 3], [['PLTE', new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255])], ['tRNS', new Uint8Array([255, 0])], ['IDAT', zlibSync(new Uint8Array([0, 0b00011000]))]])); expect([0, 1, 2, 3].map((x) => getPx(d, x, 0))).toEqual([RED, [0, 255, 0, 0], BLUE, RED]); });
  it('niveaux de gris 16 bits et RVB 8 bits', () => { expect(getPx(decodePNG(raw([1, 1, 16, 0], [['IDAT', zlibSync(new Uint8Array([0, 128, 5]))]])), 0, 0)).toEqual([128, 128, 128, 255]); expect(getPx(decodePNG(raw([1, 1, 8, 2], [['IDAT', zlibSync(new Uint8Array([0, 1, 2, 3]))]])), 0, 0)).toEqual([1, 2, 3, 255]); });
  it('entrelacement Adam7', () => { const d = decodePNG(raw([2, 2, 8, 0, 1], [['IDAT', zlibSync(new Uint8Array([0, 10, 0, 20, 0, 30, 40]))]])); expect([getPx(d, 0, 0)[0], getPx(d, 1, 0)[0], getPx(d, 0, 1)[0], getPx(d, 1, 1)[0]]).toEqual([10, 20, 30, 40]); });
  it('refuse un fichier invalide', () => expect(() => decodePNG(new Uint8Array(40))).toThrow(/PNG/));
});
describe('ZIP', () => {
  it('écrit puis relit à la demande', async () => { const w = new ZipWriter(); w.add('a/b.json', utf8('{"x":"é"}')); w.add('c.png', encodePNG(rnd(8, 8))); const z = await ZipReader.open(w.end()); expect([...z.entries.keys()]).toEqual(['a/b.json', 'c.png']); expect(text((await z.read('a/b.json'))!)).toBe('{"x":"é"}'); expect(decodePNG((await z.read('c.png'))!).w).toBe(8); expect(await z.read('zzz')).toBeNull(); });
  it('ignore les chemins dangereux', () => { expect(['../x', '/etc/x', 'a/../../x', 'C:/x', 'a\\..\\x'].map(safePath)).toEqual([null, null, null, null, null]); expect(safePath('./assets\\minecraft/x.png')).toBe('assets/minecraft/x.png'); });
  it('signale une archive cassée', async () => { await expect(ZipReader.open(new Blob([deflateSync(utf8('x')) as BlobPart]))).rejects.toThrow(/ZIP/); });
});
describe('Modes de fusion', () => {
  const mix = (b: RGBA, s: RGBA, m: BlendMode) => { const a = new Uint8ClampedArray(b); blendPixel(a, 0, s[0], s[1], s[2], s[3] / 255, m); return [...a]; };
  it('valeurs connues', () => { expect(mix([100, 200, 50, 255], [128, 128, 128, 255], 'multiply')).toEqual([50, 100, 25, 255]); expect(mix([100, 0, 0, 255], [100, 0, 0, 255], 'screen')[0]).toBe(161); expect(mix([200, 0, 0, 255], [100, 0, 0, 255], 'add')[0]).toBe(255); expect(mix([200, 10, 0, 255], [100, 50, 0, 255], 'difference').slice(0, 2)).toEqual([100, 40]); expect(mix([0, 0, 0, 255], [255, 255, 255, 127.5], 'normal')[0]).toBeCloseTo(128, -1); });
  it('un fond transparent reçoit la source telle quelle, quel que soit le mode', () => { for (const m of Object.keys(BLEND_MODES) as BlendMode[]) expect(mix([0, 0, 0, 0], [12, 34, 56, 255], m)).toEqual([12, 34, 56, 255]); });
});
describe('Calques', () => {
  const doc = () => newDoc('t.png', filledBuf(4, 4, RED), null, 'x');
  it('la texture originale est verrouillée et séparée du dessin', () => { const d = doc(); expect(d.layers.map((l) => [l.name, l.locked])).toEqual([['Texture originale', true], ['Calque 1', false]]); expect(d.activeId).toBe(d.layers[1].id); });
  it('préserve la couleur des pixels transparents de la source', () => { const s = newBuf(1, 1, new Uint8ClampedArray([9, 8, 7, 0])); expect([...composite(newDoc('t', s, null, '')).data]).toEqual([9, 8, 7, 0]); });
  it('opacité, visibilité et masque', () => {
    const d = doc(), top = d.layers[1]; top.buf!.data.set(filledBuf(4, 4, BLUE).data);
    expect(getPx(composite(d), 0, 0)).toEqual(BLUE);
    expect(getPx(composite({ ...d, layers: patchLayer(d.layers, top.id, { opacity: 0.5 }) }), 0, 0)).toEqual([127, 0, 128, 255].map((v) => expect.closeTo(v, -0.5)));
    expect(getPx(composite({ ...d, layers: patchLayer(d.layers, top.id, { visible: false }) }), 0, 0)).toEqual(RED);
    const m = newMask(d); setPx(m, 0, 0, [0, 0, 0, 255]);
    const k = composite({ ...d, layers: patchLayer(d.layers, top.id, { mask: m }) }); expect(getPx(k, 0, 0)).toEqual(RED); expect(getPx(k, 1, 0)).toEqual(BLUE);
    const ap = applyMask({ ...top, mask: m }); expect(getPx(ap.buf!, 0, 0)[3]).toBe(0); expect(ap.mask).toBeNull();
  });
  it('écrêtage sur le calque du dessous', () => { const base = makeLayer('b', newBuf(2, 1)), c = makeLayer('c', filledBuf(2, 1, BLUE), { clip: true }); setPx(base.buf!, 0, 0, RED); const o = composite({ w: 2, h: 1, layers: [base, c] }); expect(getPx(o, 0, 0)).toEqual(BLUE); expect(getPx(o, 1, 0)[3]).toBe(0); });
  it('ajoute, duplique, supprime sans partager les pixels', () => { const d = doc(), a = addLayer(d); expect(a.layers.at(-1)!.name).toBe('Calque 2'); const c = duplicateLayer(a.layers, d.layers[1].id); const src = c.layers.find((l) => l.id === d.layers[1].id)!, cp = c.layers.find((l) => l.id === c.id)!; expect(cp.buf).not.toBe(src.buf); setPx(cp.buf!, 0, 0, BLUE); expect(getPx(src.buf!, 0, 0)[3]).toBe(0); expect(removeLayer(c.layers, c.id)).toHaveLength(3); });
  it('groupes : imbrication, verrou hérité, déplacement, dissolution', () => {
    const d = doc(), g = groupLayer(d.layers, d.layers[1].id), kid = g.layers.find((l) => l.parent === g.id)!; expect(kid.name).toBe('Calque 1');
    expect(isLocked(patchLayer(g.layers, g.id, { locked: true }), kid)).toBe(true);
    const m = moveLayer(g.layers, d.layers[0].id, g.id, 'into'); expect(m.find((l) => l.source)!.parent).toBe(g.id);
    expect(moveLayer(g.layers, g.id, kid.id, 'above')).toBe(g.layers);
    expect(ungroup(g.layers, g.id).every((l) => l.parent === null)).toBe(true);
    const dup = duplicateLayer(g.layers, g.id); expect(dup.layers.filter((l) => l.parent === dup.id)).toHaveLength(1);
  });
  it('réorganise au-dessus et en dessous', () => { const d = doc(), [a, b] = d.layers; expect(moveLayer(d.layers, a.id, b.id, 'above').map((l) => l.id)).toEqual([b.id, a.id]); expect(moveLayer(d.layers, b.id, a.id, 'below').map((l) => l.id)).toEqual([b.id, a.id]); });
  it('fusionner garde le même rendu', () => {
    const d = doc(); d.layers[1].buf!.data.set(filledBuf(4, 4, [0, 200, 0, 120]).data); const layers = patchLayer(d.layers, d.layers[1].id, { blend: 'multiply', opacity: 0.7 }), before = composite({ ...d, layers });
    const m = mergeDown({ ...d, layers }, d.layers[1].id)!; expect(m.layers).toHaveLength(1); composite({ ...d, layers: m.layers }).data.forEach((v, i) => expect(Math.abs(v - before.data[i])).toBeLessThanOrEqual(1));
    const g = groupLayer(layers, d.layers[1].id), mg = mergeGroup({ ...d, layers: patchLayer(g.layers, g.id, { opacity: 0.5 }) }, g.id); expect(mg.layers).toHaveLength(2); expect(mg.layers.find((l) => l.id === g.id)!.type).toBe('raster');
  });
  it('composer une zone équivaut à la même zone du tout', () => { const d = doc(); d.layers[1].buf!.data.set(rnd(4, 4).data); const all = composite(d), r = compositeRect(d.layers, { x: 1, y: 2, w: 2, h: 2 }); expect([...r.slice(0, 4)]).toEqual(getPx(all, 1, 2)); });
});
describe('Traits 2D', () => {
  const mk = (b: Brush, color: RGBA, erase = false, buf = newBuf(16, 16), extra = {}) => ({ buf, s: new Stroke(b, color, erase, () => ({ path: 'p', buf, alphaLock: false, isMask: false, ...extra })) });
  it('le crayon 1 px ne touche qu’un pixel', () => { const { s, buf } = mk(brush('pixel'), RED); s.dab2D('p', 5.7, 3.2, 1); s.flush(); expect(contentRect(buf)).toEqual({ x: 5, y: 3, w: 1, h: 1 }); expect(getPx(buf, 5, 3)).toEqual(RED); });
  it('les tailles paires et impaires sont exactes', () => { for (const n of [2, 3, 4, 5]) { const { s, buf } = mk(brush('pixel', { size: n }), RED); s.dab2D('p', 8.2, 8.2, 1); s.flush(); const r = contentRect(buf)!; expect([r.w, r.h]).toEqual([n, n]); } });
  it('un trait rapide est continu', () => { const { s, buf } = mk(brush('pixel'), RED), b = brush('pixel'); s.dab2D('p', 0.5, 0.5, 1); walk2D(b, 0.5, 0.5, 15.5, 9.5, 1, 1, 0, (x, y, p) => s.dab2D('p', x, y, p)); s.flush(); for (let x = 0; x < 16; x++) expect([...Array(16).keys()].some((y) => getPx(buf, x, y)[3])).toBe(true); });
  it('l’opacité ne s’accumule pas dans un même trait, sauf à l’aérographe', () => { const a = mk(brush('pixel', { opacity: 0.5 }), RED); for (let i = 0; i < 9; i++) a.s.dab2D('p', 4, 4, 1); a.s.flush(); expect(getPx(a.buf, 4, 4)[3]).toBe(128); const b = mk(brush('airbrush'), RED); b.s.dab2D('p', 8, 8, 1); b.s.flush(); const one = getPx(b.buf, 8, 8)[3]; for (let i = 0; i < 20; i++) b.s.dab2D('p', 8, 8, 1); b.s.flush(); expect(getPx(b.buf, 8, 8)[3]).toBeGreaterThan(one * 3); });
  it('gomme, verrou alpha, sélection et zone limitée', () => {
    const e = mk(brush('pixel'), RED, true, filledBuf(16, 16, RED)); e.s.dab2D('p', 1, 1, 1); e.s.flush(); expect(getPx(e.buf, 1, 1)).toEqual([255, 0, 0, 0]);
    const k = mk(brush('pixel', { size: 4 }), BLUE, false, newBuf(16, 16), { alphaLock: true }); setPx(k.buf, 2, 2, RED); k.s.dab2D('p', 2, 2, 1); k.s.flush(); expect(getPx(k.buf, 2, 2)).toEqual(BLUE); expect(contentRect(k.buf)).toEqual({ x: 2, y: 2, w: 1, h: 1 });
    const z = mk(brush('pixel', { size: 9 }), RED, false, newBuf(16, 16), { sel: rectSel(16, 16, { x: 3, y: 3, w: 2, h: 2 }) }); z.s.dab2D('p', 4, 4, 1); z.s.flush(); expect(contentRect(z.buf)).toEqual({ x: 3, y: 3, w: 2, h: 2 });
    const c = mk(brush('pixel', { size: 9 }), RED, false, newBuf(16, 32), { clip: { x: 0, y: 16, w: 16, h: 16 } }); c.s.dab2D('p', 8, 16, 1); c.s.flush(); expect(contentRect(c.buf)!.y).toBe(16);
  });
  it('sur un masque, gommer peint en noir', () => { const m = newMask({ w: 4, h: 4 }), { s } = mk(brush('pixel'), RED, true, m, { isMask: true }); s.dab2D('p', 1, 1, 1); s.flush(); expect(getPx(m, 1, 1)).toEqual([0, 0, 0, 255]); });
  it('pression, symétrie, annulation', () => {
    const p = mk(brush('classic', { size: 12 }), RED); p.s.dab2D('p', 8, 8, 0.2); p.s.flush(); expect(contentRect(p.buf)!.w).toBeLessThan(8);
    const y = mk(brush('pixel'), RED); y.s.dab2D('p', 2.5, 3.5, 1, [(a, b) => [16 - a, b]]); const pt = y.s.finish(); expect(getPx(y.buf, 13, 3)).toEqual(RED); expect(pt[0].rect).toEqual({ x: 2, y: 3, w: 12, h: 1 });
    y.s.cancel(); expect(contentRect(y.buf)).toBeNull();
  });
  it('valide les pinceaux importés', () => { const [b] = parseBrushes(JSON.stringify({ brushes: [{ name: 'X', size: 9999, kind: 'tip', grain: 'zzz' }, { foo: 1 }] })); expect([b.size, b.kind, b.grain]).toEqual([512, 'round', 'none']); expect(parseBrushes('[{"foo":1}]')).toHaveLength(0); });
});
describe('Opérations', () => {
  it('remplissage contigu, global et borné', () => { const b = filledBuf(5, 1, RED); setPx(b, 2, 0, BLUE); expect([...floodMask(b, 0, 0, 0, true, fullRect(b))]).toEqual([255, 255, 0, 0, 0]); expect([...floodMask(b, 0, 0, 0, false, fullRect(b))]).toEqual([255, 255, 0, 255, 255]); expect([...floodMask(b, 0, 0, 1, true, { x: 0, y: 0, w: 4, h: 1 })]).toEqual([255, 255, 255, 255, 0]); });
  it('sélections combinées et lasso', () => { const a = rectSel(4, 1, { x: 0, y: 0, w: 2, h: 1 }), b = rectSel(4, 1, { x: 1, y: 0, w: 2, h: 1 }); expect([...combineSel(a, b, 'add')!]).toEqual([255, 255, 255, 0]); expect([...combineSel(a, b, 'subtract')!]).toEqual([255, 0, 0, 0]); expect(combineSel(a, a, 'subtract')).toBeNull(); const p = polySel(8, 8, [[1, 1], [6, 1], [6, 6], [1, 6]]); expect(p[3 * 8 + 3]).toBe(255); expect(p[7 * 8 + 7]).toBe(0); });
  it('dégradé : extrémités, transparence sans frange, tramage à deux couleurs', () => { const g = gradientColor([0, 0], [10, 0], RED, BLUE, 'linear', false); expect(g(-5, 0)).toEqual(RED); expect(g(20, 0)).toEqual(BLUE); const t = gradientColor([0, 0], [10, 0], RED, [255, 0, 0, 0], 'linear', false)(5, 0); expect(t[0]).toBe(255); expect(t[3]).toBeLessThan(255); const d = gradientColor([0, 0], [16, 0], RED, BLUE, 'linear', true); const set = new Set(Array.from({ length: 64 }, (_, i) => d(i % 16, i >> 4).join())); expect(set.size).toBe(2); });
  it('déplacement bouclé et miroir réversibles', () => { const b = rnd(8, 8), r = fullRect(b); expect(shiftBuf(shiftBuf(b, 3, 5, r, true), -3, -5, r, true).data).toEqual(b.data); expect(flipBuf(flipBuf(b, 'h', r), 'h', r).data).toEqual(b.data); expect(getPx(shiftBuf(b, 2, 0, r, false), 0, 0)).toEqual([0, 0, 0, 0]); });
  it('transformation neutre et quart de tour exacts', () => { const b = filledBuf(4, 4, RED); setPx(b, 0, 0, BLUE); const f = liftSelection(b, null, fullRect(b))!; expect(renderFloat(f, fullRect(b)).data).toEqual(b.data); const q = renderFloat({ ...f, rot: Math.PI / 2 }, fullRect(b)); expect(getPx(q, 3, 0)).toEqual(BLUE); expect(getPx(renderFloat({ ...f, sx: 0.5, sy: 0.5 }, fullRect(b)), 0, 0)[3]).toBe(0); });
  it('redimensionne en gardant le pixel art', () => { const b = rnd(16, 16), up = resizeBuf(b, 64, 64, 'nearest'); expect(getPx(up, 7, 11)).toEqual(getPx(b, 1, 2)); expect(resizeBuf(up, 16, 16, 'nearest').data).toEqual(b.data); expect(resizeBuf(b, 28, 28, 'nearest').w).toBe(28); });
  it('lissage sans frange sombre ni fuite entre images d’animation', () => { const b = newBuf(2, 2); setPx(b, 0, 0, RED); setPx(b, 0, 1, RED); const s = resizeBuf(b, 8, 8, 'bilinear'); for (let x = 0; x < 8; x++) { const p = getPx(s, x, 4); if (p[3]) expect(p[0]).toBeGreaterThan(250); } const a = newBuf(4, 8, new Uint8ClampedArray([...filledBuf(4, 4, RED).data, ...filledBuf(4, 4, BLUE).data])); const r = resizeBuf(a, 8, 16, 'bilinear', 2); expect(getPx(r, 3, 7)).toEqual(RED); expect(getPx(r, 3, 8)).toEqual(BLUE); expect(getPx(resizeBuf(filledBuf(8, 8, RED), 3, 3, 'area'), 1, 1)).toEqual(RED); });
  it('contrôle les dimensions selon la famille', () => { const B = 'assets/minecraft/textures/block/x.png', E = 'assets/minecraft/textures/entity/pig/pig.png', lv = (...a: Parameters<typeof checkSize>) => checkSize(...a).map((i) => i.level); expect(lv(B, 16, 16, null)).toEqual([]); expect(lv(B, 28, 28, null)).toEqual(['warn']); expect(lv(B, 16, 48, null)).toEqual(['warn']); expect(lv(B, 16, 48, parseAnim('{"animation":{}}'))).toEqual([]); expect(lv(B, 16, 40, parseAnim('{"animation":{}}'))).toEqual(['error']); expect(lv(E, 128, 64, null, { w: 64, h: 32 })).toEqual([]); expect(lv(E, 64, 64, null, { w: 64, h: 32 })).toEqual(['error']); });
  it('couleurs', () => { for (const h of ['#ff0000', '#123456', '#808080', '#00ffcc']) expect(hsvToRgb(...rgbToHsv(...hexToRgb(h)))).toEqual(hexToRgb(h)); const b = rnd(4, 4), k = hashBuf(b); b.data[3] ^= 1; expect(hashBuf(b)).not.toBe(k); });
});
describe('Animations', () => {
  it('lit, écrit et conserve les autres sections', () => { const src = '{"animation":{"frametime":3,"frames":[0,{"index":2,"time":9}]},"texture":{"blur":true}}', a = parseAnim(src)!; expect(a.frames).toEqual([{ index: 0 }, { index: 2, time: 9 }]); expect(JSON.parse(writeAnim(src, a)!)).toEqual(JSON.parse(src)); expect(JSON.parse(writeAnim(src, null)!)).toEqual({ texture: { blur: true } }); expect(writeAnim(null, null)).toBeNull(); expect(parseAnim('{cassé')).toBeNull(); });
  it('choisit l’image selon le temps', () => { const a = { frametime: 2, interpolate: true, frames: [] }; expect(frameSize(16, 48, a)).toEqual({ fw: 16, fh: 16, count: 3 }); expect(frameAt(a, 3, 0).index).toBe(0); expect(frameAt(a, 3, 3)).toEqual({ index: 1, next: 2, mix: 0.5 }); expect(frameAt(a, 3, 6).index).toBe(0); });
  it('ajoute et retire une image', () => { const b = newBuf(1, 2, new Uint8ClampedArray([...RED, ...BLUE])); expect([...editFrames(b, 1, 'duplicate', 0).data]).toEqual([...RED, ...RED, ...BLUE]); expect([...editFrames(b, 1, 'remove', 0).data]).toEqual(BLUE); expect(editFrames(b, 1, 'blank', 1).h).toBe(3); });
});
it('historique : annule, rétablit, coupe la branche et borne la mémoire', () => { const h = new History(100, 50); let v = 0; const go = (n: number, bytes = 1) => { const o = v; v = n; h.push({ label: '', paths: [], bytes, undo: () => { v = o; }, redo: () => { v = n; } }); }; go(1); go(2); h.undo(); expect(v).toBe(1); h.redo(); expect(v).toBe(2); h.undo(); go(5); expect(h.redo()).toBeNull(); h.undo(); h.undo(); expect(v).toBe(0); expect(h.undo()).toBeNull(); for (let i = 0; i < 10; i++) go(i, 30); expect(h.entries.length).toBe(3); });

describe('Estompe et ajustements', () => {
  const two = () => { const b = newBuf(16, 16); for (let i = 0; i < 256; i++) b.data.set(i % 16 < 8 ? [255, 0, 0, 255] : [0, 0, 255, 255], i * 4); return b; };
  const round = { ...DEFAULT_BRUSHES.find((b) => b.id === 'classic')!, size: 4, pressureSize: false };
  const run = (buf = two(), extra = {}) => { const s = new Stroke(round, [0, 255, 0, 255], false, () => ({ path: 'p', buf, alphaLock: false, isMask: false, ...extra }), true); for (let x = 4; x <= 13; x++) s.dab2D('p', x, 8, 1); return { buf, s }; };
  it('étale le rouge dans le bleu sans poser la couleur du pinceau', () => {
    const { buf, s } = run(), c = getPx(buf, 10, 8);
    expect(c[0]).toBeGreaterThan(40);
    expect(c[2]).toBeGreaterThan(0);
    expect(c[1]).toBe(0);
    expect(c[3]).toBe(255);
    const [p] = s.finish();
    expect(p.before).not.toEqual(p.after);
    s.cancel();
    expect(buf.data).toEqual(two().data);
  });
  it('ne change rien sur un aplat et n’assombrit pas au contact du vide', () => {
    const flat = newBuf(16, 16);
    flat.data.fill(200);
    expect(new Set(run(flat).buf.data)).toEqual(new Set([200]));
    const half = newBuf(16, 16);
    for (let i = 0; i < 256; i++) if (i % 16 < 8) half.data.set([240, 120, 60, 255], i * 4);
    const c = getPx(run(half).buf, 9, 8);
    expect(c[3]).toBeGreaterThan(20);
    expect(Math.abs(c[0] - 240)).toBeLessThan(6);
  });
  it('respecte la sélection', () => { const buf = two(); run(buf, { sel: new Uint8Array(256) }); expect(buf.data).toEqual(two().data); });
  it('réglages neutres : identique ; teinte, lumière, flou borné à la zone', () => {
    const b = two(), r = { x: 0, y: 0, w: 16, h: 16 };
    expect(adjustBuf(b, NO_ADJUST, r, null)).toEqual(b.data);
    const d = adjustBuf(b, { ...NO_ADJUST, bri: 0.5 }, r, null);
    expect(d[0]).toBeGreaterThan(125); expect(d[0]).toBeLessThan(130);
    const g = adjustBuf(b, { ...NO_ADJUST, sat: 0 }, r, null);
    expect(g[0]).toBe(g[1]);
    const left = { x: 0, y: 0, w: 8, h: 16 }, f = adjustBuf(b, { ...NO_ADJUST, blur: 3 }, left, null);
    expect(f).toEqual(b.data);
    expect(adjustBuf(b, { ...NO_ADJUST, blur: 2 }, r, null)[7 * 4 + 2]).toBeGreaterThan(50);
    expect(adjustBuf(b, { ...NO_ADJUST, hue: 90, blur: 1 }, r, new Uint8Array(256))).toEqual(b.data);
  });
});
