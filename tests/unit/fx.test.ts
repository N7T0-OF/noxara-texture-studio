import { describe, expect, it } from 'vitest';
import { flatQuads } from '../../src/core/model';
import { diff, histogram, jitter, makePalette, outline, pattern, replaceColor, seamless, seamScore, toPalette, type RGB } from '../../src/core/fx';
import { grabFace, putFace } from '../../src/core/face';
import { frameAt, orderFrames, orderMeta, sequence, tidy, type AnimMeta } from '../../src/core/animation';
import { filledBuf, fullRect, getPx, newBuf, setPx } from '../../src/core/pixels';

const ramp = (w = 16, h = 16) => { const b = newBuf(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) setPx(b, x, y, [x * 16, y * 16, 128, 255]); return b; };
const R = { x: 0, y: 0, w: 16, h: 16 };
describe('Atelier de textures', () => {
  it('réduit la palette au nombre demandé, sans toucher à la transparence', () => { const b = ramp(); setPx(b, 0, 0, [9, 9, 9, 0]); const p = makePalette(histogram(b, R), 6), o = toPalette(b, R, p, 0); expect(p.length).toBe(6); expect(histogram(o, R).length).toBeLessThanOrEqual(6); expect(getPx(o, 0, 0)).toEqual([9, 9, 9, 0]); expect(makePalette([[[1, 2, 3], 4]], 8)).toEqual([[1, 2, 3]]); });
  it('le tramage alterne deux couleurs de la palette', () => { const b = filledBuf(16, 16, [128, 128, 128, 255]), o = toPalette(b, R, [[100, 100, 100], [156, 156, 156]], 1); expect(histogram(o, R).length).toBe(2); expect(histogram(toPalette(b, R, [[100, 100, 100], [160, 160, 160]], 0), R).length).toBe(1); });
  it('remplace une couleur en gardant ou non le relief', () => { const b = filledBuf(4, 4, [100, 50, 50, 255]); setPx(b, 1, 0, [110, 60, 60, 255]); setPx(b, 2, 0, [0, 255, 0, 255]); const r = fullRect(b), from: RGB = [100, 50, 50], to: RGB = [20, 40, 200]; expect(getPx(replaceColor(b, r, from, to, 0.1, true), 1, 0)).toEqual([30, 50, 210, 255]); expect(getPx(replaceColor(b, r, from, to, 0.1, false), 1, 0)).toEqual([20, 40, 200, 255]); expect(getPx(replaceColor(b, r, from, to, 0.1, false), 2, 0)).toEqual([0, 255, 0, 255]); });
  it('contour extérieur et intérieur, avec ou sans coins', () => { const b = newBuf(8, 8), r = fullRect(b); for (let y = 3; y < 5; y++) for (let x = 3; x < 5; x++) setPx(b, x, y, [200, 100, 50, 255]); const n = (k: ReturnType<typeof outline>) => histogram(k, r).reduce((s, e) => s + e[1], 0); expect(n(outline(b, r, [0, 0, 0], 'out', false, false))).toBe(12); expect(n(outline(b, r, [0, 0, 0], 'out', true, false))).toBe(16); expect(getPx(outline(b, r, [1, 2, 3], 'in', false, false), 3, 3)).toEqual([1, 2, 3, 255]); expect(getPx(outline(b, r, [0, 0, 0], 'out', false, true), 2, 3)).toEqual([90, 45, 25, 255]); });
  it('détecte une couture et la supprime', () => { const b = ramp(), before = seamScore(b, R), after = seamScore(seamless(b, R, 4, 'both'), R); expect(before.h).toBeGreaterThan(5); expect(after.h).toBeLessThan(1); expect(after.v).toBeLessThan(1); expect(seamScore(filledBuf(16, 16, [5, 5, 5, 255]), R)).toEqual({ h: 0, v: 0 }); });
  it('les motifs se raccordent quand le pas divise la taille', () => { for (const k of ['checker', 'stripes', 'bricks', 'diagonal', 'dots'] as const) { const a = pattern(16, 16, R, k, 4, [255, 0, 0], [0, 0, 255]), b = pattern(32, 32, { x: 0, y: 0, w: 32, h: 32 }, k, 4, [255, 0, 0], [0, 0, 255]); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) expect(getPx(b, x + 16, y + 16)).toEqual(getPx(a, x, y)); } expect(getPx(pattern(16, 16, R, 'checker', 4, [255, 0, 0], null), 4, 0)[3]).toBe(0); });
  it('respecte la sélection, et compare deux images', () => { const b = ramp(), sel = new Uint8Array(256); sel[17] = 255; expect(diff(b, jitter(b, R, 0.5, 3, sel))!.n).toBeLessThanOrEqual(1); expect(diff(b, jitter(b, R, 0.5, 3))!.n).toBeGreaterThan(150); expect(diff(b, newBuf(8, 8))).toBeNull(); expect(diff(b, ramp())!.n).toBe(0); });
});
describe('Copie de face à face', () => {
  const info = { w: 16, h: 16, oy: 0, alpha: () => 255 };
  it('garde l’orientation visible malgré des UV retournées', () => { const q = flatQuads('a', 16, 16)[0], flip = { ...q, uv: [q.uv[2], q.uv[1], q.uv[0], q.uv[3]] as typeof q.uv }, src = ramp(), img = grabFace(q, src, info), dst = newBuf(16, 16); putFace(flip, img, dst, info); expect(diff(grabFace(flip, dst, info), img)!.n).toBe(0); expect(diff(dst, src)!.n).toBeGreaterThan(0); });
  it('change d’échelle sans déborder', () => { const q = flatQuads('a', 16, 16)[0], half = { ...q, uv: [0, 0, 0.5, 0.5] as typeof q.uv }, dst = newBuf(16, 16); putFace(half, grabFace(q, ramp(), info), dst, info); expect(getPx(dst, 7, 7)[3]).toBe(255); expect(getPx(dst, 8, 8)[3]).toBe(0); });
});
describe('Séquence d’animation', () => {
  const a = (frames: AnimMeta['frames'] = []): AnimMeta => ({ frametime: 2, interpolate: false, frames });
  const strip = () => { const b = newBuf(2, 6); for (let i = 0; i < 3; i++) for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) setPx(b, x, i * 2 + y, [i + 1, 0, 0, 255]); return b; };
  it('réordonne la bande et insère une image vide', () => { const o = orderFrames(strip(), 2, [2, null, 0, 1]); expect([0, 1, 2, 3].map((i) => getPx(o, 0, i * 2)[0])).toEqual([3, 0, 1, 2]); });
  it('les durées suivent leur image', () => { const m = a([{ index: 0, time: 5 }, { index: 1 }, { index: 2, time: 9 }]); expect(orderMeta(m, [2, 0, 1], 3)).toEqual([{ index: 0, time: 9 }, { index: 1, time: 5 }, { index: 2, time: undefined }]); expect(orderMeta(a(), [1, 0], 2)).toEqual([]); });
  it('une séquence libre garde ses répétitions', () => { expect(orderMeta(a([{ index: 0 }, { index: 1 }, { index: 2 }, { index: 1 }]), [0, 2], 3)).toEqual([{ index: 0 }, { index: 1 }]); expect(tidy([{ index: 0 }, { index: 1 }])).toEqual([]); expect(tidy([{ index: 0 }, { index: 1 }], 3)).toHaveLength(2); expect(sequence(a(), 3)).toHaveLength(3); expect(frameAt(a([{ index: 1, time: 4 }, { index: 0 }]), 2, 3).index).toBe(1); });
});
