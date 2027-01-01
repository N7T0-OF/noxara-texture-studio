import { slug } from '../core/pack';
import { db } from './db';
import { engine } from './engine';
import { buildPack, withBusy, type ExportMode } from './io';

type Perm = 'granted' | 'denied' | 'prompt';
type DirHandle = FileSystemDirectoryHandle & { queryPermission?(o: object): Promise<Perm>; requestPermission?(o: object): Promise<Perm> };
type Win = { showDirectoryPicker?: (o: object) => Promise<DirHandle> };
/** Écriture directe dans un dossier : Chrome et Edge sur ordinateur seulement. */
export const canInstall = () => typeof (window as Win).showDirectoryPicker === 'function';
interface Saved { dir: DirHandle; files: string[] }
const KEY = 'packsDir';
export const savedFolder = async () => (await db.get<Saved>(KEY).catch(() => undefined)) ?? null;
export const forgetFolder = () => db.set(KEY, undefined);
/** L'utilisateur désigne lui-même le dossier ; rien n'est lu ni écrit ailleurs. */
export async function pickFolder(): Promise<Saved | null> {
  try {
    const dir = await (window as Win).showDirectoryPicker!({ id: 'resourcepacks', mode: 'readwrite' }), old = await savedFolder();
    const s: Saved = { dir, files: old && (await old.dir.isSameEntry(dir).catch(() => false)) ? old.files : [] };
    await db.set(KEY, s);
    return s;
  } catch (e) { if ((e as Error).name === 'AbortError') return null; throw e; }
}
export const packName = () => `${slug(engine.rec!.name)}.zip`;
/** Demande d'accès : à appeler pendant un clic. */
export async function allow(s: Saved) {
  const o = { mode: 'readwrite' };
  if (!s.dir.queryPermission || (await s.dir.queryPermission(o)) === 'granted') return true;
  return (await s.dir.requestPermission!(o)) === 'granted';
}
/** Un fichier de ce nom, que l'application n'a pas écrit, occupe-t-il la place ? */
export async function clash(s: Saved) { if (s.files.includes(packName())) return false; try { await s.dir.getFileHandle(packName()); return true; } catch { return false; } }
/** Écrit le pack puis relit le fichier : le succès n'est annoncé que si le contenu est bien là. */
export async function install(s: Saved, mode: ExportMode, keys?: string[]): Promise<{ name: string; size: number }> {
  const name = packName();
  return withBusy('Installation du pack…', async () => {
    const blob = await buildPack(mode, keys), h = await s.dir.getFileHandle(name, { create: true }), w = await h.createWritable();
    try { await w.write(blob); await w.close(); } catch (e) { await w.abort().catch(() => {}); throw new Error(`Écriture refusée : ${(e as Error).message}. Si Minecraft utilise ce pack, retirez-le des packs actifs puis recommencez.`); }
    const f = await h.getFile(), a = new Uint8Array(await f.slice(-64).arrayBuffer()), b = new Uint8Array(await blob.slice(-64).arrayBuffer());
    if (f.size !== blob.size || a.some((v, i) => v !== b[i])) throw new Error('Le fichier écrit ne correspond pas au pack. Téléchargez le ZIP à la place.');
    if (!s.files.includes(name)) { s.files = [...s.files, name]; await db.set(KEY, s); }
    return { name, size: f.size };
  });
}
