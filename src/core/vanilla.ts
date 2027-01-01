import { unzipSync } from 'fflate';
import { pngSize } from './png';
import { text } from './zip';

export interface PackFormat { major: number; minor: number }
/** Ressources d'une version, tirées du client du joueur. Les PNG restent compressés dans `bin`. */
export interface VanillaIndex {
  id: string;
  label: string;
  format: PackFormat;
  /** chemin → [début, longueur, largeur, hauteur] dans `bin`. */
  textures: Record<string, [number, number, number, number]>;
  /** Textes JSON bruts : modèles, états de bloc, objets, .mcmeta. */
  json: Record<string, string>;
  lang: Record<string, string>;
  addedAt: number;
  size: number;
}
const KEEP_JSON = /^assets\/[^/]+\/(models|blockstates|items)\/.+\.json$|^assets\/[^/]+\/textures\/.+\.mcmeta$/;
const KEEP = (n: string) => n === 'version.json' || n === 'pack.mcmeta' || /^assets\/[^/]+\/textures\/.+\.png$/.test(n) || KEEP_JSON.test(n) || n === 'assets/minecraft/lang/en_us.json' || n === 'assets/minecraft/lang/fr_fr.json';

export function readFormat(versionJson: string | undefined): PackFormat | null {
  if (!versionJson) return null;
  try {
    const p = JSON.parse(versionJson).pack_version;
    if (typeof p === 'number') return { major: p, minor: 0 };
    if (p?.resource_major != null) return { major: p.resource_major, minor: p.resource_minor ?? 0 };
    if (p?.resource != null) return { major: p.resource, minor: 0 };
  } catch { /* version.json illisible */ }
  return null;
}
export function indexFiles(files: Record<string, Uint8Array>, id: string): { index: VanillaIndex; bin: Uint8Array } {
  const textures: VanillaIndex['textures'] = {}, json: VanillaIndex['json'] = {};
  const pngs: [string, Uint8Array][] = [];
  let total = 0, lang: Record<string, string> = {};
  for (const [n, b] of Object.entries(files)) {
    if (n.endsWith('.png')) { if (pngSize(b)) { pngs.push([n, b]); total += b.length; } }
    else if (KEEP_JSON.test(n)) json[n] = text(b);
  }
  for (const l of ['en_us', 'fr_fr']) {
    const f = files[`assets/minecraft/lang/${l}.json`];
    if (f) try { const all = JSON.parse(text(f)); lang = { ...lang, ...Object.fromEntries(Object.entries(all).filter(([k]) => /^(block|item|entity)\.minecraft\.[^.]+$/.test(k))) } as Record<string, string>; } catch { /* langue illisible */ }
  }
  if (!pngs.length) throw new Error('Aucune texture Minecraft trouvée dans cette archive.');
  const bin = new Uint8Array(total);
  let o = 0;
  for (const [n, b] of pngs) {
    const s = pngSize(b)!;
    bin.set(b, o);
    textures[n] = [o, b.length, s.w, s.h];
    o += b.length;
  }
  const vj = files['version.json'] && text(files['version.json']);
  let label = id;
  try { if (vj) label = JSON.parse(vj).name ?? id; } catch { /* idem */ }
  let format = readFormat(vj);
  if (!format && files['pack.mcmeta']) try { const p = JSON.parse(text(files['pack.mcmeta'])).pack; format = { major: p.pack_format ?? (Array.isArray(p.min_format) ? p.min_format[0] : p.min_format), minor: 0 }; } catch { /* idem */ }
  return { index: { id, label, format: format ?? { major: 4, minor: 0 }, textures, json, lang, addedAt: Date.now(), size: total }, bin };
}
/** Un client .jar, une archive « default resources » ou un pack complet conviennent. */
export function indexArchive(zip: Uint8Array, id: string) {
  let files = unzipSync(zip, { filter: (f) => f.name.includes('assets/') ? KEEP(f.name.slice(f.name.indexOf('assets/'))) : KEEP(f.name) });
  if (!Object.keys(files).some((k) => k.startsWith('assets/'))) files = Object.fromEntries(Object.entries(files).map(([k, v]) => [k.includes('assets/') ? k.slice(k.indexOf('assets/')) : k, v]));
  return indexFiles(files, id);
}

export const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
export interface McVersion { id: string; type: string; url: string; releaseTime: string }
/** Versions proposées : à partir de la 1.14, première à déclarer son format de pack dans le client. */
export function usableVersions(m: { versions: McVersion[] }, snapshots: boolean): McVersion[] {
  return m.versions.filter((v) => v.releaseTime >= '2019-04-23' && (v.type === 'release' || (snapshots && v.type === 'snapshot')));
}
