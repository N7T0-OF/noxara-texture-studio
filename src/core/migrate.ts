import { resolveModel, type ModelJson } from './model';
import { modelIssues } from './modeledit';
import { checkModel, type Issue } from './pack';
import type { VanillaIndex } from './vanilla';

/** Un fichier du projet, tel qu'il sera vu par la nouvelle version. */
export interface PackFile { path: string; json?: string | null }
/** Copie proposée : l'ancien emplacement n'est plus lu par le jeu, le nouveau l'est. */
export interface Move { from: string; to: string; why: string }
export interface Report { moves: Move[]; issues: Issue[]; ok: number; custom: number; added: number; removed: number; format: [number | null, number] }

/** Renommages connus entre versions, dans les deux sens. */
const RENAMED: [string, string][] = [['grass', 'short_grass'], ['grass_path', 'dirt_path'], ['grass_path_top', 'dirt_path_top'], ['grass_path_side', 'dirt_path_side'], ['scute', 'turtle_scute'], ['sign', 'oak_sign'], ['zombie_pigman', 'zombified_piglin']];
const DIRS: [string, string][] = [['/textures/blocks/', '/textures/block/'], ['/textures/items/', '/textures/item/']];
const base = (p: string) => p.slice(p.lastIndexOf('/') + 1), has = (v: VanillaIndex | null, p: string) => !!v && (!!v.textures[p] || v.json[p] != null);
const swap = (p: string, l: [string, string][], f: (p: string, a: string, b: string) => string) => l.flatMap(([a, b]) => [f(p, a, b), f(p, b, a)]).filter((q) => q !== p);
/** Emplacement probable d'un fichier disparu, du plus sûr au moins sûr ; `null` si rien de crédible. */
export function guessMove(p: string, from: VanillaIndex | null, to: VanillaIndex): Move | null {
  const dirs = swap(p, DIRS, (q, a, b) => q.replace(a, b)), ext = p.slice(p.lastIndexOf('.'));
  for (const q of dirs) if (has(to, q)) return { from: p, to: q, why: 'dossier renommé' };
  for (const r of [p, ...dirs]) for (const q of swap(r, RENAMED, (s, a, b) => (base(s) === a + ext ? s.slice(0, -base(s).length) + b + ext : s))) if (has(to, q)) return { from: p, to: q, why: 'renommé par Mojang' };
  const same = p.endsWith('.png') ? Object.keys(to.textures).filter((q) => base(q) === base(p) && !has(from, q)) : [];
  return same.length === 1 ? { from: p, to: same[0], why: 'même nom, autre dossier' } : null;
}
/**
 * Compare un projet à deux versions de Minecraft sans rien modifier.
 * `twins` associe une texture disparue à celle qui montre les mêmes pixels dans la nouvelle version.
 */
export function analyse(files: PackFile[], from: VanillaIndex | null, to: VanillaIndex, twins: Map<string, string> = new Map()): Report {
  const own = new Map(files.map((f) => [f.path, f])), issues: Issue[] = [], moves: Move[] = [];
  let ok = 0, custom = 0;
  const world = (v: VanillaIndex | null) => {
    const json = (p: string) => { const s = own.get(p)?.json ?? v?.json[p]; try { return s == null ? null : JSON.parse(s); } catch { return null; } };
    return { json, exists: (p: string) => own.has(p) || has(v, p) };
  };
  const A = world(from), B = world(to);
  for (const f of files) {
    const p = f.path;
    if (/\.mcmeta$|^pack\.png$/.test(p)) continue;
    if (has(to, p)) {
      ok++;
      const a = from?.textures[p], b = to.textures[p];
      if (a && b && a[2] * b[3] !== a[3] * b[2]) issues.push({ level: 'warn', path: p, text: `Minecraft lit maintenant cette texture en ${b[2]} × ${b[3]} au lieu de ${a[2]} × ${a[3]} : le dessin peut se décaler.` });
      if (from?.json[p] != null && to.json[p] !== from.json[p]) issues.push({ level: 'info', path: p, text: 'Minecraft a modifié ce fichier entre les deux versions. Le vôtre continuera de le remplacer.' });
    } else if (has(from, p) || (!from && /^assets\/minecraft\/textures\/(blocks|items)\//.test(p))) {
      const t = twins.get(p), m = t ? { from: p, to: t, why: 'mêmes pixels dans la nouvelle version' } : guessMove(p, from, to);
      if (m && !own.has(m.to)) moves.push(m);
      else if (m) issues.push({ level: 'info', path: p, text: `N’est plus lu par le jeu ; votre projet contient déjà ${m.to.replace('assets/minecraft/', '')}.` });
      else issues.push({ level: 'warn', path: p, text: 'N’existe plus dans cette version : le fichier est gardé, mais le jeu ne l’utilisera pas.' });
    } else custom++;
    if (/\/models\/.+\.json$/.test(p) && f.json) {
      let m: ModelJson;
      try { m = JSON.parse(f.json) as ModelJson; } catch { continue; }
      const id = p.replace(/^assets\/([^/]+)\/models\/(.+)\.json$/, '$1:$2'), mine = (t: string) => own.has(t);
      const list = (w: typeof A, v: VanillaIndex) => [...checkModel(p, m, w.exists), ...modelIssues(p, m, resolveModel(id, w.json)?.textures ?? {}, v.format.major, mine)];
      const before = new Set(from ? list(A, from).map((i) => i.text) : []);
      for (const i of list(B, to)) if (!before.has(i.text)) issues.push(i);
    } else if (/\/blockstates\/.+\.json$/.test(p) && f.json) {
      for (const [, id] of f.json.matchAll(/"model"\s*:\s*"([^"]+)"/g)) { const q = id.includes(':') ? id.replace(':', '/models/') : `minecraft/models/${id}`, k = `assets/${q}.json`; if (!B.exists(k) && !(from && !A.exists(k))) issues.push({ level: 'error', path: p, text: `Modèle introuvable dans cette version : ${id}` }); }
    }
  }
  const rank = { error: 0, warn: 1, info: 2 };
  issues.sort((a, b) => rank[a.level] - rank[b.level]);
  return { moves, issues, ok, custom, format: [from?.format.major ?? null, to.format.major], added: from ? Object.keys(to.textures).filter((p) => !from.textures[p]).length : 0, removed: from ? Object.keys(from.textures).filter((p) => !to.textures[p]).length : 0 };
}

// --- Fusion de deux packs ---
const MERGE = /(^|\/)(sounds\.json|lang\/[^/]+\.json|atlases\/[^/]+\.json|font\/[^/]+\.json)$/;
/** Fichiers qui regroupent des entrées indépendantes : deux packs peuvent y cohabiter. */
export const mergeable = (p: string) => MERGE.test(p);
/** Réunit deux fichiers de ce type. En cas d'entrée commune, celle du second gagne. */
export function mergeJson(a: string, b: string): string {
  const x = JSON.parse(a) as Record<string, unknown>, y = JSON.parse(b) as Record<string, unknown>, out: Record<string, unknown> = { ...x, ...y };
  for (const k of ['sources', 'providers']) if (Array.isArray(x[k]) && Array.isArray(y[k])) { const seen = new Set<string>(); out[k] = [...(y[k] as unknown[]), ...(x[k] as unknown[])].filter((e) => { const s = JSON.stringify(e); return !seen.has(s) && !!seen.add(s); }); }
  return JSON.stringify(out, null, 2);
}
/** Empreinte rapide, pour reconnaître deux fichiers identiques. */
export function fingerprint(d: Uint8Array): string { let h = 2166136261; for (let i = 0; i < d.length; i++) h = Math.imul(h ^ d[i], 16777619); return `${d.length}-${h >>> 0}`; }
