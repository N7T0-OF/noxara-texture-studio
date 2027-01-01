import type { AnimMeta } from '../core/animation';
import { contentRect, newBuf, readRect, uid, writeRect, type Buf } from '../core/pixels';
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
  /** Ressources favorites et dernières ouvertes, la plus récente en tête. */
  favs?: string[];
  recents?: string[];
  tags: Record<string, { modified: boolean; w: number; h: number; /** dernière modification */ at?: number }>;
  thumb?: string;
  /** Pinceaux personnels et réglages courants, pour les retrouver sur un autre appareil. */
  brushes?: { list: Brush[]; current: string; primary: string; secondary: string };
  icon?: Uint8Array;
}
export interface FileRec { project: string; path: string; data: Uint8Array; w?: number; h?: number; /** ajouté par l'éditeur et non importé */ own?: boolean }
type SLayer = Omit<Layer, 'buf' | 'mask'> & { buf?: string; mask?: string | null };
interface DocRec { project: string; path: string; w: number; h: number; layers: SLayer[]; activeId: string; anim: AnimMeta | null; srcHash: string; modified: boolean; at?: number }
/** Ancienne version d'une texture, calques compris. */
export interface VersionRec { project: string; path: string; id: string; at: number; label: string; auto: boolean; w: number; h: number; layers: (Omit<Layer, 'buf' | 'mask'> & { buf?: BufRec; mask?: BufRec })[]; activeId: string; anim: AnimMeta | null }
/** Copie complète d'un projet, au format .nxts. */
export interface BackupRec { id: string; project: string; name: string; at: number; label: string; auto: boolean; size: number }
export interface BufRec { project: string; id: string; w: number; h: number; x: number; y: number; cw: number; ch: number; data: Uint8ClampedArray }

const req = <T,>(r: IDBRequest<T>) => new Promise<T>((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const done = (t: IDBTransaction) => new Promise<void>((ok, ko) => { t.oncomplete = () => ok(); t.onabort = t.onerror = () => ko(t.error ?? new Error('Transaction interrompue')); });
let dbp: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  return (dbp ??= new Promise((ok, ko) => {
    const r = indexedDB.open('noxara-texture-studio', 2);
    r.onupgradeneeded = (e) => {
      const d = r.result;
      if (e.oldVersion < 2) { d.createObjectStore('versions', { keyPath: ['project', 'path', 'id'] }); d.createObjectStore('backups', { keyPath: 'id' }); d.createObjectStore('backupBin'); }
      if (e.oldVersion >= 1) return;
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
    const gone = (await this.backups()).filter((b) => b.project === id), t = await tx(['projects', 'docs', 'bufs', 'files', 'versions', 'backups', 'backupBin'], 'readwrite');
    t.objectStore('projects').delete(id);
    for (const b of gone) { t.objectStore('backups').delete(b.id); t.objectStore('backupBin').delete(b.id); }
    for (const s of ['docs', 'bufs', 'files', 'versions']) t.objectStore(s).delete(all(id));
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
  async putDocs(project: ProjectRec, docs: TexDoc[], saved: Map<string, number>, keep?: (path: string) => string | null) {
    const t = await tx(['projects', 'docs', 'bufs', 'versions'], 'readwrite');
    // L'état encore en base est mis de côté avant d'être remplacé, dans la même transaction.
    for (const d of docs) {
      const label = keep?.(d.path);
      if (!label) continue;
      const o = (await req(t.objectStore('docs').get([project.id, d.path]))) as DocRec | undefined;
      if (!o?.modified) continue;
      const get = async (id?: string | null) => (id ? ((await req(t.objectStore('bufs').get([project.id, id]))) as BufRec | undefined) : undefined);
      const layers: VersionRec['layers'] = [];
      for (const l of o.layers) layers.push({ ...l, buf: await get(l.buf), mask: await get(l.mask) });
      const st = t.objectStore('versions'), had = (await req(st.getAll(IDBKeyRange.bound([project.id, d.path], [project.id, d.path, []])))) as VersionRec[];
      st.put({ project: project.id, path: d.path, id: uid(), at: o.at ?? Date.now(), label, auto: true, w: o.w, h: o.h, layers, activeId: o.activeId, anim: o.anim } satisfies VersionRec);
      for (const v of had.filter((k) => k.auto).sort((a, b) => b.at - a.at).slice(14)) st.delete([v.project, v.path, v.id]);
    }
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
      t.objectStore('docs').put({ project: project.id, path: d.path, w: d.w, h: d.h, layers, activeId: d.activeId, anim: d.anim, srcHash: d.srcHash, modified: d.modified, at: Date.now() } satisfies DocRec);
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

  async versions(project: string, path: string): Promise<VersionRec[]> { return ((await req((await tx('versions', 'readonly')).objectStore('versions').getAll(IDBKeyRange.bound([project, path], [project, path, []])))) as VersionRec[]).sort((a, b) => b.at - a.at); },
  async putVersion(v: VersionRec) { const t = await tx('versions', 'readwrite'); t.objectStore('versions').put(v); await done(t); },
  async deleteVersion(v: VersionRec) { const t = await tx('versions', 'readwrite'); t.objectStore('versions').delete([v.project, v.path, v.id]); await done(t); },
  async backups(): Promise<BackupRec[]> { return ((await req((await tx('backups', 'readonly')).objectStore('backups').getAll())) as BackupRec[]).sort((a, b) => b.at - a.at); },
  async putBackup(b: BackupRec, data: ArrayBuffer) { const t = await tx(['backups', 'backupBin'], 'readwrite'); t.objectStore('backups').put(b); t.objectStore('backupBin').put(data, b.id); await done(t); },
  async backupData(id: string): Promise<ArrayBuffer | undefined> { return req((await tx('backupBin', 'readonly')).objectStore('backupBin').get(id)); },
  async deleteBackup(id: string) { const t = await tx(['backups', 'backupBin'], 'readwrite'); t.objectStore('backups').delete(id); t.objectStore('backupBin').delete(id); await done(t); },
  /** Octets occupés par projet : calques, fichiers importés, anciennes versions. */
  async usage(): Promise<Record<string, { layers: number; files: number; versions: number }>> {
    const out: Record<string, { layers: number; files: number; versions: number }> = {}, t = await tx(['bufs', 'files', 'versions'], 'readonly');
    const scan = (s: string, f: (v: never, u: { layers: number; files: number; versions: number }) => void) => { const c = t.objectStore(s).openCursor(); c.onsuccess = () => { if (!c.result) return; const v = c.result.value; f(v as never, (out[v.project] ??= { layers: 0, files: 0, versions: 0 })); c.result.continue(); }; };
    scan('bufs', (v: BufRec, u) => { u.layers += v.data.length; });
    scan('files', (v: FileRec, u) => { u.files += v.data.length; });
    scan('versions', (v: VersionRec, u) => { for (const l of v.layers) u.versions += (l.buf?.data.length ?? 0) + (l.mask?.data.length ?? 0); });
    await done(t);
    return out;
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
