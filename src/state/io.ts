import { writeAnim } from '../core/animation';
import { checkSize, resizeBuf } from '../core/ops';
import { encodePNG, decodePNG, isPng, pngSize } from '../core/png';
import { buildMcmeta, checkJson, checkModel, checkPath, packRoot, readMcmeta, slug, type Issue } from '../core/pack';
import { fullRect, hashBuf, newBuf, uid, type Buf } from '../core/pixels';
import { addLayer, compositeRect, type Layer, type TexDoc } from '../core/layers';
import { assetPath, resolveModel, type ModelJson } from '../core/model';
import { modelIssues, parseModel } from '../core/modeledit';
import { analyse, fingerprint, mergeable, mergeJson, type Move, type Report } from '../core/migrate';
import { MANIFEST, usableVersions, type McVersion, type PackFormat, type VanillaIndex } from '../core/vanilla';
import { safePath, text, utf8, ZipReader, ZipWriter } from '../core/zip';
import type { Job } from '../worker/vanilla.worker';
import { db, type BackupRec, type FileRec, type ProjectRec } from './db';
import { engine } from './engine';
import { modeler } from './modeler';
import { app, setApp, toast } from './store';
import { drawThumb } from '../ui/thumbs';

const pause = () => new Promise<void>((r) => setTimeout(r));
export function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

// --- Versions Vanilla ---
let manifest: { versions: McVersion[] } | null = null;
export async function listVersions(snapshots: boolean): Promise<McVersion[]> {
  if (!manifest) {
    try {
      const r = await fetch(MANIFEST);
      if (!r.ok) throw new Error(String(r.status));
      manifest = await r.json();
      void db.set('manifest', { versions: usableVersions(manifest!, true) });
    } catch (e) {
      manifest = (await db.get<{ versions: McVersion[] }>('manifest')) ?? null; // hors ligne : dernière liste connue
      if (!manifest) throw e;
    }
  }
  return usableVersions(manifest!, snapshots);
}
function runJob(job: Job): Promise<VanillaIndex> {
  return new Promise((ok, ko) => {
    const w = new Worker(new URL('../worker/vanilla.worker.ts', import.meta.url), { type: 'module' });
    w.onerror = (e) => { w.terminate(); ko(new Error(e.message || 'Le traitement a échoué.')); };
    w.onmessage = async ({ data }) => {
      if (data.error) { w.terminate(); ko(new Error(data.error)); }
      else if (data.done) { w.terminate(); try { await db.putVanilla(data.index, data.bin); ok(data.index); } catch (e) { ko(e as Error); } }
      else setApp({ busy: { text: data.text, progress: data.progress } });
    };
    w.postMessage(job);
  });
}
export async function withBusy<T>(text: string, f: () => Promise<T>): Promise<T> { setApp({ busy: { text } }); try { return await f(); } finally { setApp({ busy: null }); } }
export async function installVersion(id: string): Promise<VanillaIndex> {
  const have = (await db.vanilla(id))?.index;
  if (have) return have;
  if (!navigator.onLine) throw new Error(`Minecraft ${id} n’est pas sur cet appareil. Connectez-vous à Internet pour le télécharger.`);
  const v = (await listVersions(true)).find((k) => k.id === id);
  if (!v) throw new Error(`Version ${id} introuvable dans le manifeste officiel.`);
  return withBusy('Téléchargement depuis Mojang…', () => runJob({ kind: 'download', id, url: v.url }));
}
export const installArchive = (file: File, id: string) => withBusy('Lecture de l’archive…', () => runJob({ kind: 'archive', id, blob: file }));
export const installFolder = (files: PickedFile[], id: string) => withBusy('Lecture du dossier…', () => {
  const root = packRoot(files.map((f) => f.path));
  return runJob({ kind: 'folder', id, files: files.filter((f) => f.path.startsWith(root)).map((f) => ({ path: f.path.slice(root.length), file: f.file })) });
});
/** Devine la version d'un .jar d'après son version.json, sinon d'après son nom. */
export async function archiveVersion(file: File): Promise<string> {
  try { const z = await ZipReader.open(file), v = await z.read('version.json'); if (v) return JSON.parse(text(v)).id; } catch { /* pas un client */ }
  return file.name.replace(/\.(jar|zip)$/i, '');
}

// --- Projets ---
export async function createProject(name: string, description: string, v: VanillaIndex | null, fallback?: { id: string; format: PackFormat }): Promise<string> {
  const now = Date.now();
  const rec: ProjectRec = { id: uid(), name: name.trim() || 'Sans titre', description, version: v?.id ?? fallback?.id ?? '', format: v?.format ?? fallback?.format ?? { major: 34, minor: 0 }, createdAt: now, updatedAt: now, open: [], states: {}, tags: {} };
  await db.putProject(rec);
  void navigator.storage?.persist?.();
  return rec.id;
}
export async function duplicateProject(id: string) {
  const p = await db.project(id);
  if (p) await db.duplicateProject(id, { ...p, id: uid(), name: `${p.name} (copie)`, createdAt: Date.now(), updatedAt: Date.now() });
}
/** Ce que le changement de version ferait au projet. Lecture seule. */
export async function versionReport(v: VanillaIndex): Promise<Report> {
  return withBusy(`Comparaison avec ${v.label}…`, async () => {
    const rec = engine.rec!, from = engine.vanilla, paths = new Set([...engine.files.keys(), ...Object.entries(rec.tags).filter(([, t]) => t.modified).map(([p]) => p)]);
    await engine.flush();
    const gone = [...paths].filter((p) => from?.textures[p] && !v.textures[p]), twins = new Map<string, string>();
    if (from && gone.length) {
      // Une texture déplacée garde ses pixels : on la cherche parmi les nouvelles de même taille.
      const load = async (id: string) => { const r = await db.vanilla(id); return r ? (r.bin instanceof Blob ? r.bin : new Blob([r.bin])) : null; }, a = await load(from.id), b = await load(v.id);
      const key = async (bin: Blob, e: [number, number, number, number]) => hashBuf(decodePNG(new Uint8Array(await bin.slice(e[0], e[0] + e[1]).arrayBuffer())));
      const sizes = new Set(gone.map((p) => from.textures[p].slice(2).join())), fresh = new Map<string, string[]>();
      if (a && b) {
        for (const [p, e] of Object.entries(v.textures)) if (!from.textures[p] && !engine.files.has(p) && sizes.has(e.slice(2).join())) { const k = await key(b, e); fresh.set(k, [...(fresh.get(k) ?? []), p]); }
        for (const p of gone) { const t = fresh.get(await key(a, from.textures[p])); if (t?.length === 1) twins.set(p, t[0]); }
      }
    }
    return analyse([...paths].map((path) => ({ path, json: path.endsWith('.json') && engine.files.has(path) ? engine.jsonText(path) : null })), from, v, twins);
  });
}
export async function setProjectVersion(v: VanillaIndex, moves: Move[] = []) {
  const rec = engine.rec!;
  await engine.flush();
  if (Object.keys(rec.tags).length || engine.files.size) await withBusy('Sauvegarde du projet…', () => backup(`Avant passage en ${v.label}`));
  // Sur le projet en mémoire aussi : une sauvegarde en attente réécrirait sinon l'ancienne version à la fermeture.
  Object.assign(rec, { version: v.id, format: v.format });
  await db.putProject(rec);
  await engine.open(rec.id);
  if (moves.length) await withBusy('Copie vers les nouveaux emplacements…', () => engine.carry(moves));
}

// --- Format .nxts : une archive ZIP (JSON + PNG) lisible par n'importe quel outil ---
const NXTS = 1;
async function projectBlob(rec: ProjectRec): Promise<Blob> {
    const id = rec.id;
    const z = new ZipWriter(), docs: unknown[] = [];
    const { icon, ...meta } = rec;
    for (const p of await db.docPaths(id)) {
      const d = (await db.doc(id, p))!;
      for (const l of d.layers) for (const b of [l.buf, l.mask]) if (b) z.add(`layers/${b.id}.png`, encodePNG(b));
      docs.push({ ...d, layers: d.layers.map((l) => ({ ...l, buf: l.buf?.id, mask: l.mask?.id })) });
      await pause();
    }
    const own: string[] = [];
    await db.eachFile(id, (f) => { z.add(`files/${f.path}`, f.data); if (f.own) own.push(f.path); });
    if (icon) z.add('icon.png', icon);
    z.add('nxts.json', utf8(JSON.stringify({ format: NXTS, app: 'Noxara Texture Studio', project: meta, docs, own })));
    return z.end();
}
export async function exportProject(id: string) {
  const rec = await db.project(id);
  if (rec) await withBusy('Préparation du projet…', async () => download(await projectBlob(rec), `${slug(rec.name)}.nxts`));
}

// --- Sauvegardes : des copies complètes du projet, gardées dans le navigateur ---
const AUTO_BACKUPS = 4;
export async function backup(label: string, auto = true) {
  const rec = engine.rec;
  if (!rec) return;
  await engine.flush();
  const b = await projectBlob(rec), m: BackupRec = { id: uid(), project: rec.id, name: rec.name, at: Date.now(), label, auto, size: b.size };
  try { await db.putBackup(m, await b.arrayBuffer()); } catch (e) { throw new Error(`Sauvegarde impossible, rien n’a été modifié : ${(e as Error)?.name === 'QuotaExceededError' ? 'le stockage du navigateur est plein. Supprimez d’anciennes sauvegardes dans Stockage.' : (e as Error)?.message ?? e}`); }
  for (const o of (await db.backups()).filter((k) => k.project === rec.id && k.auto).slice(AUTO_BACKUPS)) await db.deleteBackup(o.id);
}
/** Une copie par jour de travail, en arrière-plan ; les gros packs importés en sont dispensés. */
export async function dailyBackup() {
  const rec = engine.rec;
  if (!rec || !Object.keys(rec.tags).length || [...engine.files.values()].reduce((s, f) => s + f.size, 0) > 40e6) return;
  const last = (await db.backups()).find((b) => b.project === rec.id);
  if (!last || (Date.now() - last.at > 864e5 && rec.updatedAt > last.at)) await backup('Automatique du jour').catch((e) => toast(e.message, 'error'));
}
const day = (t: number) => new Date(t).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
/** Une sauvegarde s'ouvre toujours comme un nouveau projet : l'actuel n'est jamais écrasé. */
export async function restoreBackup(b: BackupRec): Promise<string> {
  const d = await db.backupData(b.id);
  if (!d) throw new Error('Sauvegarde introuvable.');
  return importProject(new Blob([d]), `${b.name} (${day(b.at)})`);
}
export async function downloadBackup(b: BackupRec) { const d = await db.backupData(b.id); if (d) download(new Blob([d]), `${slug(b.name)}-${new Date(b.at).toISOString().slice(0, 10)}.nxts`); }
export async function importProject(file: Blob, name?: string): Promise<string> {
  return withBusy('Ouverture du projet…', async () => {
    const z = await ZipReader.open(file), head = await z.read('nxts.json');
    if (!head) throw new Error('Ce fichier n’est pas un projet Noxara Texture Studio.');
    const j = JSON.parse(text(head)) as { format: number; project: ProjectRec; docs: (Omit<TexDoc, 'layers'> & { layers: (Omit<Layer, 'buf' | 'mask'> & { buf?: string; mask?: string })[] })[]; own: string[] };
    if (j.format > NXTS) throw new Error('Ce projet vient d’une version plus récente de l’application. Rechargez la page pour la mettre à jour.');
    const rec: ProjectRec = { ...j.project, id: uid(), ...(name && { name }), updatedAt: Date.now(), icon: (await z.read('icon.png')) ?? undefined };
    const own = new Set(j.own);
    let batch: FileRec[] = [];
    for (const p of z.entries.keys()) if (p.startsWith('files/')) {
      const data = (await z.read(p))!, path = p.slice(6), s = pngSize(data);
      batch.push({ project: rec.id, path, data, w: s?.w, h: s?.h, own: own.has(path) });
      if (batch.length >= 200) { await db.putFiles(batch); batch = []; }
    }
    if (batch.length) await db.putFiles(batch);
    for (const d of j.docs) {
      const layers: Layer[] = [];
      const buf = async (id?: string) => { const b = id && (await z.read(`layers/${id}.png`)); return b ? decodePNG(b) : undefined; };
      for (const l of d.layers) layers.push({ ...l, buf: l.type === 'raster' ? (await buf(l.buf)) ?? newBuf(d.w, d.h) : undefined, mask: (await buf(l.mask)) ?? null });
      await db.putDocs(rec, [{ ...d, layers, editMask: false }], new Map());
    }
    await db.putProject(rec);
    return rec.id;
  });
}

// --- Import de packs, d'images et de dossiers ---
export interface PickedFile { path: string; file: File }
export function pickFiles(opts: { accept?: string; folder?: boolean; multiple?: boolean }): Promise<PickedFile[]> {
  return new Promise((ok) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.multiple = opts.multiple ?? true;
    if (opts.accept) i.accept = opts.accept;
    if (opts.folder) i.webkitdirectory = true;
    i.style.display = 'none';
    i.dataset.testid = 'file-input';
    document.body.append(i);
    const end = (r: PickedFile[]) => { i.remove(); ok(r); };
    i.onchange = () => end([...(i.files ?? [])].map((file) => ({ path: file.webkitRelativePath || file.name, file })));
    i.oncancel = () => end([]);
    i.click();
  });
}
/** Fichiers et dossiers glissés sur la page. */
export async function droppedFiles(dt: DataTransfer): Promise<PickedFile[]> {
  const out: PickedFile[] = [];
  const walk = async (e: FileSystemEntry): Promise<void> => {
    if (e.isFile) { const file = await new Promise<File>((ok, ko) => (e as FileSystemFileEntry).file(ok, ko)); out.push({ path: e.fullPath.replace(/^\//, ''), file }); return; }
    const r = (e as FileSystemDirectoryEntry).createReader();
    for (;;) { const l = await new Promise<FileSystemEntry[]>((ok, ko) => r.readEntries(ok, ko)); if (!l.length) break; for (const k of l) await walk(k); }
  };
  // Tout est lu avant la première attente : le navigateur vide ensuite `dt`. Seuls les dossiers passent par l'API d'entrées.
  const list = [...dt.items].filter((i) => i.kind === 'file').map((i) => ({ dir: i.webkitGetAsEntry?.(), file: i.getAsFile() }));
  for (const { dir, file } of list) if (dir?.isDirectory) await walk(dir); else if (file) out.push({ path: file.name, file });
  return out;
}
export type Decision = 'replace' | 'skip' | 'duplicate' | 'layer' | 'merge';
export interface ImportItem { path: string; size: number; conflict: boolean; /** texture déjà retouchée dans le projet */ edited: boolean; read: () => Promise<Uint8Array>; decision: Decision }
export interface ImportPlan { /** fichiers déjà identiques dans le projet */ same: number; title: string; items: ImportItem[]; ignored: string[]; meta: ReturnType<typeof readMcmeta>; loose: boolean }

export async function planImport(files: PickedFile[]): Promise<ImportPlan> {
  const src: { path: string; size: number; read: () => Promise<Uint8Array> }[] = [];
  const zips = files.filter((f) => /\.(zip|jar|mcpack)$/i.test(f.path)), rest = files.filter((f) => !zips.includes(f));
  for (const f of zips) {
    const z = await ZipReader.open(f.file), root = packRoot([...z.entries.keys()]);
    for (const e of z.entries.values()) if (e.path.startsWith(root)) src.push({ path: e.path.slice(root.length), size: e.size, read: async () => (await z.read(e.path))! });
  }
  const root = packRoot(rest.map((f) => f.path)), packed = rest.some((f) => /(^|\/)assets\/|pack\.mcmeta$/.test(f.path));
  const loose = !zips.length && !packed;
  for (const f of rest) {
    if (packed && !f.path.startsWith(root)) continue;
    const p = packed ? f.path.slice(root.length) : f.path.split('/').pop()!;
    src.push({ path: p, size: f.file.size, read: async () => new Uint8Array(await f.file.arrayBuffer()) });
  }
  const items: ImportItem[] = [], ignored: string[] = [], seen = new Set<string>(), have = new Map<string, string>();
  let same = 0;
  if (engine.rec) await db.eachFile(engine.rec.id, (f) => void have.set(f.path, fingerprint(f.data)));
  for (const s of src) {
    let path = safePath(s.path);
    if (!path || /(^|\/)(__MACOSX|\.git|\.DS_Store|Thumbs\.db)/.test(path)) { ignored.push(s.path); continue; }
    if (loose) {
      if (!/\.png$/i.test(path)) { ignored.push(s.path); continue; }
      path = guessPath(path);
    }
    if (seen.has(path)) { ignored.push(s.path); continue; }
    seen.add(path);
    const edited = !!engine.rec?.tags[path]?.modified, conflict = engine.files.has(path) || edited;
    const h = have.get(path);
    if (h && !edited && +h.split('-')[0] === s.size && fingerprint(await s.read()) === h) { same++; continue; }
    items.push({ ...s, path, conflict, edited, decision: conflict ? (mergeable(path) && engine.files.has(path) ? 'merge' : 'skip') : 'replace' });
  }
  const m = items.find((i) => i.path === 'pack.mcmeta');
  return { title: zips[0]?.path ?? (files[0]?.path.includes('/') ? files[0].path.split('/')[0] : `${files.length} fichier(s)`), same, items, ignored, meta: m ? readMcmeta(text(await m.read())) : null, loose };
}
/** Une image isolée va sur la texture du même nom, sinon dans textures/block. */
function guessPath(name: string): string {
  const n = name.toLowerCase().replace(/[^a-z0-9_.-]+/g, '_');
  const hit = ['block', 'item'].map((k) => `assets/minecraft/textures/${k}/${n}`).find((p) => engine.exists(p)) ?? Object.keys(engine.vanilla?.textures ?? {}).find((p) => p.endsWith(`/${n}`));
  return hit ?? `assets/minecraft/textures/block/${n}`;
}
const freePath = (p: string) => { for (let i = 1; ; i++) { const q = p.replace(/(\.[^./]+)?$/, (e) => `_${i}${e}`); if (!engine.exists(q)) return q; } };
export async function runImport(plan: ImportPlan) {
  const list = plan.items.filter((i) => i.decision !== 'skip');
  await withBusy('Importation…', async () => {
    await engine.flush();
    if (list.some((i) => i.conflict)) await backup('Avant import');
    let batch: { path: string; data: Uint8Array }[] = [];
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      let data = await it.read();
      if (it.decision === 'merge') { const cur = await db.file(engine.rec!.id, it.path); try { if (cur) data = utf8(mergeJson(text(cur.data), text(data))); } catch { throw new Error(`${it.path} : JSON illisible, fusion impossible. Choisissez Remplacer ou Ignorer.`); } }
      if (it.decision === 'layer' && isPng(data)) { await imageToLayer(it.path, decodePNG(data), plan.title); continue; }
      // Le nouveau fichier d'abord : sans ses calques, la texture se recharge depuis lui.
      if (it.decision === 'replace' && engine.rec!.tags[it.path]) { await engine.addFiles([{ path: it.path, data }]); await engine.dropDoc(it.path); continue; }
      batch.push({ path: it.decision === 'duplicate' ? freePath(it.path) : it.path, data });
      if (batch.length >= 200) { await engine.addFiles(batch); batch = []; setApp({ busy: { text: `Importation… ${i} / ${list.length}`, progress: i / list.length } }); }
    }
    if (batch.length) await engine.addFiles(batch);
    if (plan.meta && engine.rec && list.some((i) => i.path === 'pack.mcmeta')) engine.rec.description = plan.meta.description;
    const icon = list.find((i) => i.path === 'pack.png');
    if (icon && engine.rec) engine.rec.icon = await icon.read();
    engine.touchRec();
    await engine.reloadAfterImport();
  });
  return list.length;
}
/** Pose une image sur un nouveau calque, mise à l'échelle sans flou si besoin. */
export async function imageToLayer(path: string, img: Buf, name: string) {
  await engine.loadTexture(path);
  const d = engine.ensureDoc(path);
  if (!d) return;
  const r = engine.region(path);
  const out = newBuf(d.w, d.h), fit = img.w === d.w && img.h === d.h ? img : resizeBuf(img, r.w, r.h, 'nearest');
  for (let y = 0; y < fit.h; y++) out.data.set(fit.data.subarray(y * fit.w * 4, (y + 1) * fit.w * 4), ((fit === img ? y : y + r.y) * d.w) * 4);
  engine.edit('Image importée', path, (k) => { const a = addLayer(k, { name: name.slice(0, 40), buf: out }); return { layers: a.layers, activeId: a.id }; });
}
/** Décode une image quelconque (PNG sans perte, le reste par le navigateur). */
export async function decodeImage(f: Blob): Promise<Buf> {
  const b = new Uint8Array(await f.arrayBuffer());
  if (isPng(b)) return decodePNG(b);
  const i = await createImageBitmap(f), c = document.createElement('canvas');
  c.width = i.width; c.height = i.height;
  const x = c.getContext('2d')!;
  x.drawImage(i, 0, 0);
  return newBuf(i.width, i.height, x.getImageData(0, 0, i.width, i.height).data as Uint8ClampedArray);
}

// --- Export du resource pack ---
export type ExportMode = 'changes' | 'full' | 'selection';
/** Fichiers dont dépendent des ressources : textures, modèles et leurs parents, états de bloc. */
export function filesOf(keys: string[]): Set<string> {
  const out = new Set<string>();
  for (const k of keys) {
    const r = engine.byKey.get(k);
    if (!r) continue;
    for (const p of r.textures) { out.add(p); out.add(`${p}.mcmeta`); }
    if (r.kind === 'texture') continue;
    out.add(assetPath(r.id, 'blockstates'));
    out.add(assetPath(r.id, 'blockstates').replace('/blockstates/', '/items/'));
    for (const id of modeler.refs(r)) for (let m: string | undefined = id; m; ) { const p: string = assetPath(m, 'models'); if (out.has(p)) break; out.add(p); m = (engine.json(p) as ModelJson | null)?.parent; }
  }
  return out;
}
export interface ExportPlan { files: { path: string; kind: 'edited' | 'imported' | 'meta' }[]; issues: Issue[]; edited: number; imported: number }
const meta = () => buildMcmeta(engine.jsonText('pack.mcmeta'), { description: engine.rec!.description || engine.rec!.name, format: engine.rec!.format });

export function planExport(mode: ExportMode, keys: string[] = []): ExportPlan {
  const rec = engine.rec!, files: ExportPlan['files'] = [], issues: Issue[] = [];
  const only = mode === 'selection' ? filesOf(keys) : null;
  const edited = Object.entries(rec.tags).filter(([p, t]) => t.modified && (!only || only.has(p))).map(([p]) => p), set = new Set(edited);
  for (const p of edited) files.push({ path: p, kind: 'edited' });
  for (const [p, f] of engine.files) {
    if (set.has(p) || p === 'pack.mcmeta' || p === 'pack.png') continue;
    if (only ? only.has(p) : f.own || mode === 'full') files.push({ path: p, kind: f.own ? 'edited' : 'imported' });
  }
  for (const f of files) {
    const bad = checkPath(f.path);
    if (bad) issues.push(bad);
    if (f.path.endsWith('.png')) {
      const s = engine.size(f.path);
      if (!s) { issues.push({ level: 'error', path: f.path, text: 'Image PNG illisible.' }); continue; }
      if (f.kind === 'edited' || mode === 'full') for (const k of checkSize(f.path, s.w, s.h, engine.anim(f.path), engine.vanillaSize(f.path))) issues.push({ ...k, path: f.path });
    } else if (/\.(json|mcmeta)$/.test(f.path)) {
      const src = engine.jsonText(f.path) ?? '', e = checkJson(f.path, src);
      if (e) issues.push(e);
      else if (/\/models\//.test(f.path)) {
        const m = JSON.parse(src) as ModelJson, id = f.path.replace(/^assets\/([^/]+)\/models\/(.+)\.json$/, '$1:$2');
        if (!engine.vanilla) continue;
        issues.push(...checkModel(f.path, m, engine.exists));
        // Un modèle importé fonctionne peut-être ainsi dans son pack : on prévient sans parler d'erreur.
        const soft = (i: Issue): Issue => (f.kind === 'imported' && i.level === 'error' ? { ...i, level: 'warn' } : i);
        try { issues.push(...modelIssues(f.path, parseModel(src), resolveModel(id, engine.json)?.textures ?? {}, rec.format.major, (p) => !!engine.files.get(p)?.own).map(soft)); } catch (x) { issues.push(soft({ level: 'error', path: f.path, text: (x as Error).message })); }
      }
    }
  }
  const old = engine.jsonText('pack.mcmeta'), m = old ? readMcmeta(old) : null;
  if (m && (m.max < rec.format.major || m.min > rec.format.major)) issues.push({ level: 'warn', path: 'pack.mcmeta', text: `Le pack importé visait le format ${m.min === m.max ? m.min : `${m.min} à ${m.max}`} ; l’export déclare aussi le format ${rec.format.major} (${rec.version}). Certains fichiers ont pu changer d’emplacement entre ces versions.` });
  if (!files.length) issues.push({ level: 'info', path: '', text: only ? 'Rien de modifié dans cette sélection : le pack ne contiendra que ses métadonnées.' : 'Aucune modification pour l’instant : le pack ne contiendra que ses métadonnées.' });
  const rank = { error: 0, warn: 1, info: 2 };
  issues.sort((a, b) => rank[a.level] - rank[b.level]);
  return { files, issues, edited: files.filter((f) => f.kind === 'edited').length, imported: files.filter((f) => f.kind === 'imported').length };
}
export async function buildPack(mode: ExportMode, keys?: string[]): Promise<Blob> {
  engine.commitFloat();
  await engine.flush();
  const rec = engine.rec!, plan = planExport(mode, keys), z = new ZipWriter();
  z.add('pack.mcmeta', utf8(meta()));
  z.add('pack.png', rec.icon ?? (await defaultIcon()));
  for (let i = 0; i < plan.files.length; i++) {
    const { path } = plan.files[i], tag = rec.tags[path];
    if (tag?.modified) {
      const d = engine.docs.get(path) ?? (await db.doc(rec.id, path))!;
      z.add(path, encodePNG({ w: d.w, h: d.h, data: compositeRect(d.layers, fullRect(d)) }, 9));
      const m = writeAnim(engine.jsonText(`${path}.mcmeta`), d.anim);
      if (m) z.add(`${path}.mcmeta`, utf8(m));
    } else z.add(path, (await db.file(rec.id, path))!.data);
    if (i % 50 === 0) { setApp({ busy: { text: 'Création du pack…', progress: i / plan.files.length } }); await pause(); }
  }
  return z.end();
}
export async function exportPack(mode: ExportMode, keys?: string[]) {
  await withBusy('Création du pack…', async () => download(await buildPack(mode, keys), `${slug(engine.rec!.name)}.zip`));
}
async function defaultIcon(): Promise<Uint8Array> {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const r = engine.res ?? engine.lib[0];
  if (r) await drawThumb(c, r);
  const x = c.getContext('2d')!;
  return encodePNG(newBuf(128, 128, x.getImageData(0, 0, 128, 128).data as Uint8ClampedArray));
}
export const renderIcon = defaultIcon;
export const isBusy = () => !!app().busy;
