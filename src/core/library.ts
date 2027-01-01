import { assetPath, fullId, resolveModel, resolveTexture, stateModels, defaultState, texPath, type BlockStateJson, type ElementJson, type JsonSource, type ModelJson } from './model';
import { frName, fold } from './frnames';
import { entityTemplate } from './entity';

export const CATEGORIES = {
  blocks: 'Blocs', items: 'Objets', tools: 'Outils', weapons: 'Armes', armor: 'Armures', entities: 'Entités', animals: 'Animaux',
  particles: 'Particules', gui: 'Interface', environment: 'Environnement', misc: 'Divers',
} as const;
export type Category = keyof typeof CATEGORIES;
export interface Resource {
  /** « block:minecraft:dirt », « item:minecraft:apple » ou « tex:assets/… ». */
  key: string;
  kind: 'block' | 'item' | 'texture';
  /** Identifiant Minecraft, ou chemin pour une texture seule. */
  id: string;
  name: string;
  category: Category;
  search: string;
  /** Texture montrée par défaut et textures liées. */
  textures: string[];
}
const ANIMALS = /(pig|cow|mooshroom|sheep|chicken|wolf|cat|ocelot|horse|donkey|mule|llama|rabbit|fox|bee|panda|bear|polarbear|turtle|parrot|frog|tadpole|axolotl|goat|camel|sniffer|armadillo|dolphin|squid|fish|bat|strider|allay|nautilus|happy_ghast)/;
const TOOLS = /(_pickaxe|_axe|_shovel|_hoe|shears|fishing_rod|flint_and_steel|brush|compass|clock|spyglass|bucket|lead|name_tag|_on_a_stick)/;
const WEAPONS = /(_sword|_spear|^bow|^crossbow|^trident|^mace|arrow|^shield)/;
const ARMOR = /(_helmet|_chestplate|_leggings|_boots|_horse_armor|wolf_armor|elytra|nautilus_armor|armor_trim|empty_armor_slot)/;

export function categorize(path: string): Category {
  const p = path.replace(/^assets\/[^/]+\/textures\//, ''), n = p.split('/').pop()!.replace('.png', '');
  if (p.startsWith('block/')) return 'blocks';
  if (p.startsWith('item/')) return ARMOR.test(n) ? 'armor' : WEAPONS.test(n) ? 'weapons' : TOOLS.test(n) ? 'tools' : 'items';
  if (/^(models\/armor|entity\/equipment|trims)\//.test(p)) return 'armor';
  if (p.startsWith('entity/')) return ANIMALS.test(p) ? 'animals' : 'entities';
  if (p.startsWith('particle/')) return 'particles';
  if (/^(gui|font|mob_effect|map)\//.test(p)) return 'gui';
  if (/^(environment|colormap)\//.test(p)) return 'environment';
  return 'misc';
}
const pretty = (s: string) => { const t = s.replace(/[_/]+/g, ' ').trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
const WRAP: Record<string, string> = { water: 'block/water_still', lava: 'block/lava_still' };
/** Blocs dont la texture vit dans textures/entity (modèle codé en dur dans le jeu). */
const ENTITY_BLOCK: Record<string, string> = { chest: 'entity/chest/normal', trapped_chest: 'entity/chest/trapped', ender_chest: 'entity/chest/ender', copper_chest: 'entity/chest/copper', exposed_copper_chest: 'entity/chest/copper_exposed', weathered_copper_chest: 'entity/chest/copper_weathered', oxidized_copper_chest: 'entity/chest/copper_oxidized' };
/** Têtes : seule la tête du modèle de l'entité est montrée. */
const HEADS: Record<string, string> = { skeleton_skull: 'entity/skeleton/skeleton', wither_skeleton_skull: 'entity/skeleton/wither_skeleton', zombie_head: 'entity/zombie/zombie', creeper_head: 'entity/creeper/creeper', player_head: 'entity/player/wide/steve' };
const AIR = /^(air|cave_air|void_air|barrier|light|structure_void|moving_piston|bubble_column|.*_wall_(sign|hanging_sign|banner|fan|torch|head|skull)|wall_torch)$/;

/** Textures d'un bloc dans son état par défaut, puis celles de tous ses autres modèles. */
export function blockTextures(id: string, get: JsonSource): string[] {
  const [ns, n] = fullId(id).split(':');
  if (ns === 'minecraft' && WRAP[n]) return [texPath(WRAP[n]), texPath(WRAP[n].replace('still', 'flow'))];
  if (ns === 'minecraft' && (ENTITY_BLOCK[n] ?? HEADS[n])) return [texPath(ENTITY_BLOCK[n] ?? HEADS[n])];
  const bs = get(assetPath(id, 'blockstates')) as BlockStateJson | null;
  if (!bs) return [];
  const all = [...Object.values(bs.variants ?? {}), ...(bs.multipart ?? []).map((m) => m.apply)].flat().map((a) => a.model);
  const models = new Set([...stateModels(bs, defaultState(bs)).map((a) => a.model), ...all]);
  const out = new Set<string>();
  for (const m of models) {
    const r = resolveModel(m, get);
    // Sans éléments, le jeu dessine le bloc en code : sa texture de particules serait trompeuse. La vraie texture reste listée à part.
    if (!r?.elements) continue;
    for (const el of r.elements) for (const d of ['north', 'south', 'east', 'west', 'up', 'down'] as const) {
      const f = el.faces?.[d], t = f && resolveTexture(f.texture, r.textures);
      if (t) out.add(t);
    }
  }
  return [...out];
}
/** Premier modèle « simple » trouvé dans une définition d'objet (items/*.json, 1.21.4 et plus). */
export function itemModelRef(def: unknown): string | null {
  if (!def || typeof def !== 'object') return null;
  const o = def as Record<string, unknown>;
  if (typeof o.model === 'string') return o.model;
  if (/special$/.test(String(o.type))) return null;
  for (const k of ['fallback', 'on_false', 'model', 'models', 'entries', 'cases', 'on_true']) {
    const v = o[k];
    for (const c of Array.isArray(v) ? v : [v]) { const r = itemModelRef(c); if (r) return r; }
  }
  return null;
}
/** Tous les modèles cités par une définition d'objet, celui par défaut en premier. */
export function itemModels(id: string, get: JsonSource): string[] {
  const def = get(assetPath(id, 'items')) as { model?: unknown } | null, [ns, n] = fullId(id).split(':');
  if (!def) return [`${ns}:item/${n}`];
  const out = new Set<string>(), first = itemModelRef(def.model);
  if (first) out.add(first);
  const walk = (o: unknown) => { if (!o || typeof o !== 'object') return; if (!Array.isArray(o) && typeof (o as { model?: unknown }).model === 'string') out.add((o as { model: string }).model); Object.values(o).forEach(walk); };
  walk(def.model);
  return [...out];
}
/** Éléments d'un objet en volume, dont le modèle n'est pas une simple image. */
export function itemElements(id: string, get: JsonSource) { const ref = itemModels(id, get)[0], r = ref ? resolveModel(ref, get) : null; return r?.elements ? r : null; }
const elementTextures = (r: { elements: ElementJson[] | null; textures: Record<string, string> }) => [...new Set((r.elements ?? []).flatMap((el) => Object.values(el.faces ?? {}).map((f) => resolveTexture(f!.texture, r.textures))))].filter((t): t is string => !!t);
export function itemLayers(id: string, get: JsonSource): string[] | null {
  const ref = itemModels(id, get)[0];
  const r = ref ? resolveModel(ref, get) : null;
  if (!r?.generated) return null;
  const out: string[] = [];
  for (let i = 0; r.textures[`layer${i}`]; i++) { const t = resolveTexture(r.textures[`layer${i}`], r.textures); if (t) out.push(t); }
  return out.length ? out : null;
}

export function buildLibrary(paths: Iterable<string>, get: JsonSource, lang: Record<string, string>): Resource[] {
  const blocks = new Set<string>(), items = new Set<string>(), itemModels = new Set<string>(), texs = new Set<string>();
  for (const p of paths) {
    let m;
    if ((m = /^assets\/([^/]+)\/blockstates\/(.+)\.json$/.exec(p))) blocks.add(`${m[1]}:${m[2]}`);
    else if ((m = /^assets\/([^/]+)\/items\/(.+)\.json$/.exec(p))) items.add(`${m[1]}:${m[2]}`);
    else if ((m = /^assets\/([^/]+)\/models\/item\/(.+)\.json$/.exec(p))) itemModels.add(`${m[1]}:${m[2]}`);
    else if (/^assets\/[^/]+\/textures\/.+\.png$/.test(p)) texs.add(p);
  }
  const src = items.size ? items : itemModels;
  const out: Resource[] = [], used = new Set<string>();
  const mk = (kind: Resource['kind'], id: string, name: string, category: Category, textures: string[]) => {
    const en = name, fr = frName(en);
    textures.forEach((t) => used.add(t));
    out.push({ key: `${kind === 'texture' ? 'tex' : kind}:${id}`, kind, id, name: fr ?? en, category, textures, search: fold(`${fr ?? ''} ${en} ${id}`) });
  };
  for (const id of blocks) {
    const [ns, n] = id.split(':');
    if (AIR.test(n)) continue;
    const t = blockTextures(id, get).filter((p) => texs.has(p));
    if (t.length) mk('block', id, lang[`block.${ns}.${n}`] ?? pretty(n), 'blocks', t);
  }
  for (const id of src) {
    const [ns, n] = id.split(':');
    const solid = itemElements(id, get), t = (itemLayers(id, get) ?? (solid && elementTextures(solid)))?.filter((p) => texs.has(p));
    if (!t?.length || (blocks.has(id) && t.every((p) => used.has(p)))) { t?.forEach((p) => used.add(p)); continue; }
    if (items.size === 0 && !lang[`item.${ns}.${n}`] && !lang[`block.${ns}.${n}`] && Object.keys(lang).length && ns === 'minecraft') continue;
    mk('item', id, lang[`item.${ns}.${n}`] ?? lang[`block.${ns}.${n}`] ?? pretty(n), categorize(t[0]) === 'blocks' ? 'items' : categorize(`assets/${ns}/textures/item/${n}.png`), t);
  }
  for (const p of texs) {
    if (used.has(p) && !entityTemplate(p)) continue;
    const short = p.replace(/^assets\/[^/]+\/textures\//, '').replace('.png', ''), file = short.split('/').pop()!;
    const dir = short.split('/').slice(1, -1).join(' ');
    const cat = categorize(p);
    const base = cat === 'entities' || cat === 'animals' ? lang[`entity.minecraft.${file}`] : undefined;
    const label = pretty(file);
    mk('texture', p, base ?? (dir && !file.includes(dir) ? `${label} (${dir.replace(/_/g, ' ')})` : label), cat, [p]);
  }
  const rank = Object.fromEntries(Object.keys(CATEGORIES).map((k, i) => [k, i]));
  const col = new Intl.Collator('fr');
  return out.sort((a, b) => rank[a.category] - rank[b.category] || col.compare(a.name, b.name));
}
export const specialBlock = (id: string): { cube?: string; entity?: string; head?: boolean } | null => {
  const [ns, n] = fullId(id).split(':');
  if (ns !== 'minecraft') return null;
  return WRAP[n] ? { cube: texPath(WRAP[n]) } : ENTITY_BLOCK[n] ? { entity: texPath(ENTITY_BLOCK[n]) } : HEADS[n] ? { entity: texPath(HEADS[n]), head: true } : null;
};

const GRASS = '#91bd59', FOLIAGE = '#77ab2f';
/** Teinte appliquée en jeu aux faces marquées `tintindex` (biome plaines). */
export function tintFor(id: string): string | null {
  const n = fullId(id).split(':')[1];
  if (/spruce_leaves/.test(n)) return '#619961';
  if (/birch_leaves/.test(n)) return '#80a755';
  if (/(leaves|vine)$/.test(n)) return FOLIAGE;
  if (/water|cauldron/.test(n)) return '#3f76e4';
  if (/redstone_wire/.test(n)) return '#ff0000';
  if (/lily_pad/.test(n)) return '#208030';
  if (/stem$/.test(n)) return '#e0c71c';
  if (/grass|fern|sugar_cane|petals|wildflowers|bush/.test(n)) return GRASS;
  return null;
}
export type { ModelJson };
