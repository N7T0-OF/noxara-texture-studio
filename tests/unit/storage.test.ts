import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import { newDoc } from '../../src/core/layers';
import { filledBuf, getPx, setPx } from '../../src/core/pixels';
import { indexArchive } from '../../src/core/vanilla';
import { db, type ProjectRec } from '../../src/state/db';
import { fakeJar } from '../fixture';

const rec = (id: string): ProjectRec => ({ id, name: 'P', description: '', version: '1.21.1', format: { major: 34, minor: 0 }, createdAt: 1, updatedAt: 1, open: [], states: {}, tags: {} });
describe('Stockage local', () => {
  const d = newDoc('t/a.png', filledBuf(16, 16, [1, 2, 3, 255]), null, 'h'), saved = new Map<string, number>();
  beforeAll(async () => { setPx(d.layers[1].buf!, 5, 6, [255, 0, 0, 128]); d.layers[1].mask = filledBuf(16, 16, [255, 255, 255, 255]); await db.putDocs(rec('p1'), [d], saved); });
  it('restaure calques, masque et pixels à l’identique', async () => { const r = (await db.doc('p1', 't/a.png'))!; expect(r.layers.map((l) => l.name)).toEqual(['Texture originale', 'Calque 1']); expect(getPx(r.layers[1].buf!, 5, 6)).toEqual([255, 0, 0, 128]); expect(r.layers[1].buf!.data).toEqual(d.layers[1].buf!.data); expect(r.layers[1].mask!.data[0]).toBe(255); expect(r.activeId).toBe(d.activeId); });
  it('n’écrit que les tampons modifiés et supprime les orphelins', async () => {
    const before = new Map(saved); setPx(d.layers[1].buf!, 0, 0, [9, 9, 9, 255]); await db.putDocs(rec('p1'), [d], saved);
    expect(saved.get(d.layers[0].buf!.id)).toBe(before.get(d.layers[0].buf!.id)); expect(saved.get(d.layers[1].buf!.id)).toBeGreaterThan(before.get(d.layers[1].buf!.id)!);
    const gone = d.layers[1].buf!.id; await db.putDocs(rec('p1'), [{ ...d, layers: [d.layers[0]] }], saved); expect(saved.has(gone)).toBe(false); expect((await db.doc('p1', 't/a.png'))!.layers).toHaveLength(1);
  });
  it('duplique et supprime un projet sans toucher l’autre', async () => { await db.putFiles([{ project: 'p1', path: 'x.json', data: new Uint8Array([1]) }]); await db.duplicateProject('p1', rec('p2')); await db.deleteProject('p1'); expect(await db.doc('p1', 't/a.png')).toBeNull(); expect(await db.file('p1', 'x.json')).toBeUndefined(); expect((await db.doc('p2', 't/a.png'))!.w).toBe(16); expect((await db.file('p2', 'x.json'))!.data[0]).toBe(1); });
  it('conserve plusieurs versions Vanilla', async () => { for (const v of ['1.20.1', '1.21.1']) { const { index, bin } = indexArchive(fakeJar(), v); await db.putVanilla(index, bin); } expect((await db.vanillaIds()).sort()).toEqual(['1.20.1', '1.21.1']); expect((await db.vanilla('1.20.1'))!.index.id).toBe('1.20.1'); });
});
