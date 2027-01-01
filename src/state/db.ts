import type { AnimMeta } from '../core/animation';
import { contentRect, newBuf, readRect, writeRect, type Buf } from '../core/pixels';
import type { Layer, TexDoc } from '../core/layers';
import type { Brush } from '../core/brush';
import type { PackFormat, VanillaIndex } from '../core/vanilla';

/*
 * IndexedDB. Chaque tampon de calque est un enregistrement distinct, réduit à sa zone non vide :
 * un trait ne réécrit donc que le calque touché, pas tout le projet.
 */
export interface ProjectRec {
  id: string;
  name: string;
  description: string;
  version: string;
  format: PackFormat;
  createdAt: number;
  updatedAt: number;
  /** Ressources ouvertes, affichées dans l'arborescence des calques. */
  open: string[];
  active?: { res: string; tex: string };
  /** État de bloc choisi, par ressource. */
  states: Record<string, Record<string, string>>;
  /** Ressources dont la teinte du biome est gardée, même si une couleur n'y est pas exacte. */
  keepTint?: string[];
  tags: Record<string, { modified: boolean; w: number; h: number }>;
  thumb?: string;
  /** Pinceaux personnels et réglages courants, pour les retrouver sur un autre appareil. */
  brushes?: { list: Brush[]; current: string; primary: string; secondary: string };
  icon?: Uint8Array;
}
export interface FileRec { project: string; path: string; data: Uint8Array; w?: number; h?: number; /** ajouté par l'éditeur et non importé */ own?: boolean }
type SLayer = Omit<Layer, 'buf' | 'mask'> & { buf?: string; mask?: string | null };
interface DocRec { project: string; path: string; w: number; h: number; layers: SLayer[]; activeId: string; anim: AnimMeta | null; srcHash: string; modified: boolean }
interface BufRec { project: string; id: string; w: number; h: number; x: number; y: number; cw: number; ch: number; data: Uint8ClampedArray }

const req = <T,>(r: IDBRequest<T>) => new Promise<T>((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const done = (t: IDBTransaction) => new Promise<void>((ok, ko) => { t.oncomplete = () => ok(); t.onabort = t.onerror = () => ko(t.error ?? new Error('Transaction interrompue')); });
let dbp: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  return (dbp ??= new Promise((ok, ko) => {
    const r = indexedDB.open('noxara-texture-studio', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('projects', { keyPath: 'id' });
      for (const [s, k] of [['docs', 'path'], ['bufs', 'id'], ['files', 'path']]) d.createObjectStore(s, { keyPath: ['project', k] });
      d.createObjectStore('vanilla', { keyPath: 'id' });
      d.createObjectStore('vanillaBin');
      d.createObjectStore('kv');
    };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); dbp = null; }; ok(r.result); };
    r.onerror = () => { dbp = null; ko(r.error); };
    r.onblocked = () => ko(new Error('Une autre fenêtre bloque la base locale.'));
  }));
}
const all = (p: string) => IDBKeyRange.bound([p], [p, []]);
async function tx(stores: string | string[], mode: IDBTransactionMode) { return (await open()).transaction(stores, mode); }

export const db = {
  async projects(): Promise<ProjectRec[]> { return (await req((await tx('projects', 'readonly')).objectStore('projects').getAll())).sort((a, b) => b.updatedAt - a.updatedAt); },
  async project(id: string): Promise<ProjectRec | undefined> { return req((await tx('projects', 'readonly')).objectStore('projects').get(id)); },
  async putProject(p: ProjectRec) { const t = await tx('projects', 'readwrite'); t.objectStore('projects').put(p); await done(t); },
  async deleteProject(id: string) {
    const t = await tx(['projects', 'docs', 'bufs', 'files'], 'readwrite');
    t.objectStore('projects').delete(id);
    for (const s of ['docs', 'bufs', 'files']) t.objectStore(s).delete(all(id));
    await done(t);
  },
  async duplicateProject(id: string, to: ProjectRec) {
    const t = await tx(['projects', 'docs', 'bufs', 'files'], 'readwrite');
    t.objectStore('projects').put(to);
    for (const s of ['docs', 'bufs', 'files']) {
      const st = t.objectStore(s), c = st.openCursor(all(id));
      c.onsuccess = () => { if (c.result) { st.put({ ...c.result.value, project: to.id }); c.result.continue(); } };
    }
    await done(t);
  },

  /** Enregistre une texture ; `saved` retient la révision déjà écrite de chaque tampon. */
  async putDocs(project: ProjectRec, docs: TexDoc[], saved: Map<string, number>) {
    const t = await tx(['projects', 'docs', 'bufs'], 'readwrite');
    const wrote: [string, number][] = [], dead: string[] = [];
    t.objectStore('projects').put(project);
    for (const d of docs) {
      const live = new Map<string, Buf>();
      for (const l of d.layers) for (const b of [l.buf, l.mask]) if (b) live.set(b.id, b);
      const old = t.objectStore('docs').get([project.id, d.path]) as IDBRequest<DocRec | undefined>;
      old.onsuccess = () => {
        for (const l of old.result?.layers ?? []) for (const id of [l.buf, l.mask]) if (id && !live.has(id)) { t.objectStore('bufs').delete([project.id, id]); dead.push(id); }
      };
      for (const b of live.values()) {
        if (saved.get(b.id) === b.rev) continue;
        const r = contentRect(b) ?? { x: 0, y: 0, w: 0, h: 0 };
        t.objectStore('bufs').put({ project: project.id, id: b.id, w: b.w, h: b.h, x: r.x, y: r.y, cw: r.w, ch: r.h, data: readRect(b, r) } satisfies BufRec);
        wrote.push([b.id, b.rev]);
      }
      const layers = d.layers.map((l): SLayer => ({ ...l, buf: l.buf?.id, mask: l.mask?.id ?? null }));
      t.objectStore('docs').put({ project: project.id, path: d.path, w: d.w, h: d.h, layers, activeId: d.activeId, anim: d.anim, srcHash: d.srcHash, modified: d.modified } satisfies DocRec);
    }
    await done(t);
    for (const [id, rev] of wrote) saved.set(id, rev);
    for (const id of dead) saved.delete(id);
  },
  async deleteDoc(project: string, path: string) {
    const t = await tx(['docs', 'bufs'], 'readwrite'), g = t.objectStore('docs').get([project, path]) as IDBRequest<DocRec | undefined>;
    g.onsuccess = () => { for (const l of g.result?.layers ?? []) for (const id of [l.buf, l.mask]) if (id) t.objectStore('bufs').delete([project, id]); t.objectStore('docs').delete([project, path]); };
    await done(t);
  },
  async docPaths(project: string): Promise<string[]> { return ((await req((await tx('docs', 'readonly')).objectStore('docs').getAllKeys(all(project)))) as string[][]).map((k) => k[1]); },
  async doc(project: string, path: string, saved?: Map<string, number>): Promise<TexDoc | null> {
    const t = await tx(['docs', 'bufs'], 'readonly');
    const r = (await req(t.objectStore('docs').get([project, path]))) as DocRec | undefined;
    if (!r) return null;
    const load = async (id?: string | null) => {
      if (!id) return undefined;
      const b = (await req(t.objectStore('bufs').get([project, id]))) as BufRec | undefined;
      const out = newBuf(b?.w ?? r.w, b?.h ?? r.h);
      out.id = id;
      if (b?.cw) writeRect(out, { x: b.x, y: b.y, w: b.cw, h: b.ch }, new Uint8ClampedArray(b.data));
      if (b) saved?.set(id, out.rev);
      return out;
    };
    const layers: Layer[] = [];
    for (const l of r.layers) layers.push({ ...l, buf: await load(l.buf), mask: (await load(l.mask)) ?? null });
    return { path, w: r.w, h: r.h, layers, activeId: r.activeId, editMask: false, anim: r.anim, srcHash: r.srcHash, modified: r.modified };
  },

  async putFiles(files: FileRec[]) { const t = await tx('files', 'readwrite'); for (const f of files) t.objectStore('files').put(f); await done(t); },
  async deleteFiles(project: string, paths: string[]) { const t = await tx('files', 'readwrite'); for (const p of paths) t.objectStore('files').delete([project, p]); await done(t); },
  async file(project: string, path: string): Promise<FileRec | undefined> { return req((await tx('files', 'readonly')).objectStore('files').get([project, path])); },
  async eachFile(project: string, f: (r: FileRec) => void) {
    const t = await tx('files', 'readonly'), c = t.objectStore('files').openCursor(all(project));
    c.onsuccess = () => { if (c.result) { f(c.result.value); c.result.continue(); } };
    await done(t);
  },

  async vanillaList(): Promise<VanillaIndex[]> { return req((await tx('vanilla', 'readonly')).objectStore('vanilla').getAll()); },
  async vanillaIds(): Promise<string[]> { return (await req((await tx('vanilla', 'readonly')).objectStore('vanilla').getAllKeys())) as string[]; },
  async vanilla(id: string): Promise<{ index: VanillaIndex; bin: Blob | ArrayBuffer } | null> {
    const t = await tx(['vanilla', 'vanillaBin'], 'readonly');
    const [index, bin] = await Promise.all([req(t.objectStore('vanilla').get(id)), req(t.objectStore('vanillaBin').get(id))]);
    return index && bin ? { index, bin } : null;
  },
  async putVanilla(index: VanillaIndex, bin: Uint8Array) {
    // Pas de Blob : Safari en navigation privée ne sait pas les ranger dans IndexedDB.
    const t = await tx(['vanilla', 'vanillaBin'], 'readwrite');
    t.objectStore('vanilla').put(index);
    t.objectStore('vanillaBin').put(bin.buffer, index.id);
    await done(t);
  },
  async deleteVanilla(id: string) { const t = await tx(['vanilla', 'vanillaBin'], 'readwrite'); t.objectStore('vanilla').delete(id); t.objectStore('vanillaBin').delete(id); await done(t); },

  async get<T>(k: string): Promise<T | undefined> { return req((await tx('kv', 'readonly')).objectStore('kv').get(k)); },
  async set(k: string, v: unknown) { const t = await tx('kv', 'readwrite'); t.objectStore('kv').put(v, k); await done(t); },
};
