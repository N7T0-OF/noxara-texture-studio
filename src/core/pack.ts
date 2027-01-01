import type { PackFormat } from './vanilla';
import { assetPath, resolveTexture, type ModelJson } from './model';

export interface PackInfo { description: string; format: PackFormat }
type Meta = { pack?: Record<string, unknown>; [k: string]: unknown };
const majorOf = (v: unknown): number | null => (typeof v === 'number' ? v : Array.isArray(v) && typeof v[0] === 'number' ? v[0] : null);

/** À partir du format 65 (1.21.9), Minecraft attend min_format / max_format. */
export function buildMcmeta(original: string | null, info: PackInfo): string {
  let meta: Meta = {};
  try { if (original) meta = JSON.parse(original); } catch { /* pack.mcmeta cassé : on le reconstruit */ }
  const old = (meta.pack ?? {}) as Record<string, unknown>, f = info.format.major;
  const pack: Record<string, unknown> = { ...old, description: typeof old.description === 'object' && plainDescription(old.description) === info.description ? old.description : info.description };
  const sf = old.supported_formats;
  const range = Array.isArray(sf) ? sf : sf && typeof sf === 'object' ? [(sf as Record<string, number>).min_inclusive, (sf as Record<string, number>).max_inclusive] : typeof sf === 'number' ? [sf, sf] : typeof old.pack_format === 'number' ? [old.pack_format, old.pack_format] : null;
  const lo = Math.min(f, majorOf(old.min_format) ?? range?.[0] ?? f), hi = Math.max(f, majorOf(old.max_format) ?? range?.[1] ?? f);
  delete pack.supported_formats; delete pack.min_format; delete pack.max_format; delete pack.pack_format;
  if (hi >= 65) { pack.min_format = lo; pack.max_format = hi; }
  if (lo < 65) {
    pack.pack_format = Math.min(f, 64);
    if (f < 65) pack.pack_format = f;
    if (lo !== hi) pack.supported_formats = { min_inclusive: lo, max_inclusive: hi };
  }
  return JSON.stringify({ ...meta, pack }, null, 2);
}
export function plainDescription(d: unknown): string {
  if (typeof d === 'string') return d;
  if (Array.isArray(d)) return d.map(plainDescription).join('');
  if (d && typeof d === 'object') return String((d as { text?: string }).text ?? '') + plainDescription((d as { extra?: unknown }).extra);
  return '';
}
export function readMcmeta(s: string): { description: string; min: number; max: number } | null {
  try {
    const p = JSON.parse(s).pack;
    if (!p) return null;
    const sf = p.supported_formats, r = Array.isArray(sf) ? sf : sf && typeof sf === 'object' ? [sf.min_inclusive, sf.max_inclusive] : null;
    const pf = majorOf(p.pack_format);
    return { description: plainDescription(p.description), min: majorOf(p.min_format) ?? r?.[0] ?? pf ?? 0, max: majorOf(p.max_format) ?? r?.[1] ?? pf ?? 0 };
  } catch { return null; }
}

/** Trouve la racine d'un pack, même si l'archive l'enferme dans un sous-dossier. */
export function packRoot(paths: string[]): string {
  const c = paths.filter((p) => p === 'pack.mcmeta' || p.endsWith('/pack.mcmeta')).sort((a, b) => a.split('/').length - b.split('/').length)[0];
  if (c) return c.slice(0, -'pack.mcmeta'.length);
  const m = paths.map((p) => /^(.*?)(?:^|(?<=\/))assets\/[^/]+\//.exec(p)).find(Boolean);
  return m ? m[1] : '';
}

export interface Issue { level: 'error' | 'warn' | 'info'; path: string; text: string; fix?: string }
const NAME_OK = /^[a-z0-9_.\-/]+$/;
export function checkPath(p: string): Issue | null {
  return /(^|\/)assets\//.test(p) && !NAME_OK.test(p) ? { level: 'error', path: p, text: 'Nom invalide : Minecraft n’accepte que a-z, 0-9, « _ », « - » et « . ».' } : null;
}
export function checkJson(path: string, src: string): Issue | null {
  try { JSON.parse(src); return null; } catch (e) { return { level: 'error', path, text: `JSON invalide : ${(e as Error).message}` }; }
}
/** Parents et textures d'un modèle introuvables dans le pack et dans Vanilla. */
export function checkModel(path: string, m: ModelJson, exists: (p: string) => boolean): Issue[] {
  const out: Issue[] = [];
  if (m.parent && !/builtin\//.test(m.parent) && !exists(assetPath(m.parent, 'models'))) out.push({ level: 'error', path, text: `Modèle parent introuvable : ${m.parent}` });
  for (const [k, v] of Object.entries(m.textures ?? {})) {
    const r = typeof v === 'string' ? v : v?.sprite;
    if (!r || r.startsWith('#')) continue;
    const t = resolveTexture(r, {});
    if (t && !exists(t)) out.push({ level: 'error', path, text: `Texture manquante pour « ${k} » : ${r}` });
  }
  return out;
}
export const slug = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w\-. ]+/g, '').trim().replace(/\s+/g, '_') || 'resource_pack';
