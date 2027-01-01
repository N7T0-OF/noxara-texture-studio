import { itemModels, specialBlock } from '../core/library';
import { assetPath, fullId, resolveModel, resolveTexture, stateModels, texPath, type BlockStateJson, type Dir, type ElementJson, type FaceJson, type ModelJson } from '../core/model';
import { convertFlat, editableModel, faceKeys, freeKey, isFlatModel, mirrorEl, moveEl, newElement, ownTextures, parseModel, printModel, turnEl, type Shape } from '../core/modeledit';
import { hexToRgb, newBuf } from '../core/pixels';
import { encodePNG } from '../core/png';
import { utf8 } from '../core/zip';
import { tintBuf } from '../core/ops';
import type { Resource } from '../core/library';
import { engine, type Change, type ModelEdit } from './engine';
import { app, bump, setApp, toast } from './store';

const own = (path: string) => { const s = engine.jsonText(path); return s == null ? null : (engine.json(path) as ModelJson | null); };
const get = (path: string) => (engine.me?.path === path ? engine.me.json : engine.json(path));
/** Éditeur de modèles JSON : toute modification passe par `commit` et s'annule comme un trait. */
export const modeler = {
  /** Modèles dessinés par la ressource, celui affiché en premier. Vide : géométrie codée dans le jeu. */
  refs(r: Resource | null = engine.res): string[] {
    if (!r || r.kind === 'texture') return [];
    if (r.kind === 'item') return itemModels(r.id, engine.json).map(fullId);
    if (specialBlock(r.id)) return [];
    const bs = engine.json(assetPath(r.id, 'blockstates')) as BlockStateJson | null;
    if (!bs) return [];
    const all = [...Object.values(bs.variants ?? {}), ...(bs.multipart ?? []).map((m) => m.apply)].flat();
    return [...new Set([...stateModels(bs, engine.stateOf(r.key)), ...all].map((a) => fullId(a.model)))];
  },
  /**
   * Fixe la teinte du biome dans les textures et la retire des modèles : en jeu, la couleur posée est
   * alors exactement celle choisie. Les autres blocs qui partagent ces textures suivent.
   */
  async bakeTint() {
    const r = engine.res, hex = engine.tintHex();
    if (!r || !hex) return;
    engine.commitFloat();
    const t = hexToRgb(hex).map((v) => v / 255) as [number, number, number], faces = (id: string) => { const m = resolveModel(id, engine.json); return (m?.elements ?? []).flatMap((e) => Object.values(e.faces ?? {})).filter((f) => (f!.tintindex ?? -1) >= 0).map((f) => resolveTexture(f!.texture, m!.textures)); };
    const tex = new Set(this.refs(r).flatMap(faces).filter((p): p is string => !!p)), models = new Set<string>();
    for (const o of engine.lib) if (o.kind === 'block' && o.textures.some((p) => tex.has(p))) for (const id of this.refs(o)) if (faces(id).some((p) => p && tex.has(p))) models.add(id);
    await Promise.all([...tex].map((p) => engine.loadTexture(p)));
    if (engine.res !== r) return;
    const files = [...models].map((id): Change => {
      const path = assetPath(id, 'models'), m = editableModel(id, engine.json, own(path)), names = resolveModel(id, engine.json)!.textures;
      for (const e of m.elements!) for (const f of Object.values(e.faces)) if (tex.has(resolveTexture(f!.texture, names) ?? '')) delete f!.tintindex;
      return { path, data: utf8(printModel(m)) };
    });
    engine.history.group('Couleurs exactes', () => {
      for (const p of tex) engine.edit('Teinte fixée', p, (d) => ({ layers: d.layers.map((l) => (l.buf ? { ...l, buf: tintBuf(l.buf, t) } : l)) }));
      engine.editFiles('Teinte retirée du modèle', files);
    });
    bump('history');
  },
  isFlat: (id: string) => isFlatModel(id, engine.json),
  /** Autres blocs qui utilisent directement ce modèle : ils changeront aussi. */
  sharedWith(id: string): string[] {
    const out: string[] = [];
    for (const r of engine.lib) {
      if (r.kind !== 'block' || r.key === engine.res?.key || specialBlock(r.id)) continue;
      const t = engine.jsonText(assetPath(r.id, 'blockstates'));
      if (!t || !t.includes(fullId(id).split(':')[1])) continue;
      const bs = engine.json(assetPath(r.id, 'blockstates')) as BlockStateJson;
      if ([...Object.values(bs.variants ?? {}), ...(bs.multipart ?? []).map((m) => m.apply)].flat().some((a) => fullId(a.model) === fullId(id))) out.push(r.name);
    }
    return out;
  },
  textures: () => (engine.me ? resolveModel(engine.me.id, get)?.textures ?? {} : {}),
  open(id: string) {
    engine.commitFloat();
    const path = assetPath(id, 'models');
    engine.me = { id, path, base: { elements: [] }, json: { elements: [] }, sel: [], face: null, hidden: new Set() };
    this.reload();
    if (engine.me.json.elements!.length) { engine.me.sel = [0]; }
    setApp({ mode3d: 'model', ...(app().view === '2d' && { view: '3d' }) });
    void engine.buildModel();
  },
  close() { if (!engine.me) return; engine.me = null; setApp({ mode3d: 'paint', activeFace: null }); void engine.buildModel(); },
  /** Reprend le modèle depuis le fichier, après une écriture ou une annulation. */
  reload() {
    const me = engine.me;
    if (!me) return;
    me.base = editableModel(me.id, engine.json, own(me.path));
    me.json = me.base;
    const n = me.base.elements!.length;
    me.sel = me.sel.filter((i) => i < n);
    me.hidden = new Set([...me.hidden].filter((i) => i < n));
  },
  primary(): ElementJson | null { const me = engine.me; return me?.sel.length ? me.json.elements![me.sel[me.sel.length - 1]] ?? null : null; },
  select(i: number | null, additive = false, face: Dir | null = null) {
    const me = engine.me;
    if (!me) return;
    if (i == null) me.sel = additive ? me.sel : [];
    else if (additive) me.sel = me.sel.includes(i) ? me.sel.filter((k) => k !== i) : [...me.sel, i];
    else me.sel = [i];
    me.face = i == null ? null : face ?? me.face;
    this.focus();
    bump('model');
  },
  setFace(d: Dir) { const me = engine.me; if (!me) return; me.face = d; this.focus(); bump('model'); },
  /** La face choisie devient la face active : la vue 2D et les calques suivent sa texture. */
  focus() {
    const me = engine.me;
    if (!me) return;
    const i = me.face == null || !me.sel.length ? -1 : engine.model.quads.findIndex((q) => q.el === me.sel[me.sel.length - 1] && q.dir === me.face);
    if (i >= 0) { const t = engine.model.quads[i].tex; void engine.loadTexture(t).then(() => { if (engine.me === me && engine.model.quads[i]?.tex === t) engine.setTex(t, i); }); } else if (app().activeFace != null) setApp({ activeFace: null });
  },
  /** Aperçu sans écriture : `fn` repart toujours du dernier état enregistré. */
  preview(fn: (m: ModelJson) => void) { const me = engine.me; if (!me) return; me.json = structuredClone(me.base); fn(me.json); engine.showEdit(); },
  cancel() { const me = engine.me; if (me && me.json !== me.base) { me.json = me.base; engine.showEdit(); } },
  commit(label: string, fn?: (m: ModelJson) => void, extra: Change[] = []) {
    const me = engine.me;
    if (!me) return;
    const next = structuredClone(fn ? me.base : me.json);
    fn?.(next);
    if (!extra.length && JSON.stringify(next) === JSON.stringify(me.base)) { this.cancel(); return; }
    // Les groupes de Blockbench désignent les éléments par leur rang : périmés dès qu'on en ajoute ou retire.
    if (next.elements!.length !== me.base.elements!.length) delete next.groups;
    engine.editFiles(label, [...extra, { path: me.path, data: utf8(printModel(next)) }]);
  },
  /** Applique `fn` à chaque élément choisi. */
  map: (fn: (el: ElementJson) => ElementJson) => (m: ModelJson) => { for (const i of engine.me!.sel) if (m.elements![i]) m.elements![i] = fn(m.elements![i]); },
  edit(label: string, fn: (el: ElementJson) => ElementJson) { if (engine.me?.sel.length) this.commit(label, this.map(fn)); },
  /** Ne touche que l'élément affiché dans le panneau. */
  editOne(label: string, fn: (el: ElementJson) => ElementJson) { const i = engine.me?.sel.at(-1); if (i != null) this.commit(label, (m) => { m.elements![i] = fn(m.elements![i]); }); },
  editFace(label: string, d: Dir, fn: (f: FaceJson, el: ElementJson) => FaceJson | null) {
    this.editOne(label, (el) => { const faces = { ...el.faces }, f = fn(faces[d] ?? { texture: this.defaultTexture() }, el); if (f) faces[d] = f; else delete faces[d]; return { ...el, faces }; });
  },
  defaultTexture() { const t = this.textures(), k = faceKeys(t); return `#${k[0] ?? 'texture'}`; },

  add(s: Shape) {
    const me = engine.me!, k = this.primary(), tex = (me.face && k?.faces[me.face]?.texture) || Object.values(k?.faces ?? {})[0]?.texture || this.defaultTexture(), n = me.base.elements!.length;
    me.sel = [n]; me.face = s === 'plane' ? 'south' : 'up';
    this.commit('Élément ajouté', (m) => { m.elements!.push(newElement(s, tex, n)); });
  },
  duplicate() {
    const me = engine.me!, src = [...me.sel].sort((a, b) => a - b), n = me.base.elements!.length;
    if (!src.length) return;
    me.sel = src.map((_, i) => n + i);
    this.commit('Élément dupliqué', (m) => { for (const i of src) { const e = m.elements![i]; m.elements!.push({ ...structuredClone(e), ...(e.name && { name: `${e.name} copie` }) }); } });
  },
  remove() {
    const me = engine.me!, gone = new Set(me.sel);
    if (!gone.size) return;
    me.sel = []; me.face = null; me.hidden = new Set();
    this.commit(gone.size > 1 ? 'Éléments supprimés' : 'Élément supprimé', (m) => { m.elements = m.elements!.filter((_, i) => !gone.has(i)); });
  },
  reorder(i: number, d: -1 | 1) { const j = i + d, me = engine.me!; if (j < 0 || j >= me.base.elements!.length) return; me.sel = [j]; this.commit('Ordre des éléments', (m) => { const e = m.elements!; [e[i], e[j]] = [e[j], e[i]]; }); },
  nudge(axis: 0 | 1 | 2, by: number) { const d: [number, number, number] = [0, 0, 0]; d[axis] = by; this.edit('Déplacement', (e) => moveEl(e, d)); },
  mirror(axis: 0 | 1 | 2) { this.edit('Miroir', (e) => mirrorEl(e, axis)); },
  turn() { if (engine.me?.sel.some((i) => !turnEl(engine.me!.base.elements![i]))) { toast('Un élément tourné sur plusieurs axes ne peut pas pivoter d’un quart de tour.'); return; } this.edit('Quart de tour', (e) => turnEl(e)!); },
  toggleHidden(i: number) { const h = engine.me!.hidden; if (!h.delete(i)) h.add(i); engine.showEdit(); },

  // --- Textures du modèle ---
  setTexture(key: string, id: string) { this.commit('Texture du modèle', (m) => { m.textures = { ...m.textures, [key]: id }; if (!this.textures().particle && key !== 'particle') m.textures.particle = `#${key}`; }); },
  /** Ajoute une texture au modèle et, si on le demande, la pose sur la face choisie. */
  addTexture(id: string, where: 'none' | 'face' | 'element', extra: Change[] = []) {
    const me = engine.me!, t = this.textures(), known = faceKeys(t).find((k) => resolveTexture(`#${k}`, t) === texPath(id)), key = known ?? freeKey(Object.keys(t), fullId(id).split('/').pop()!.replace(/[^a-z0-9_]/g, '_')), i = me.sel.at(-1), d = me.face;
    this.commit('Texture ajoutée', (m) => {
      if (!known) m.textures = { ...m.textures, ...(!t.particle && { particle: `#${key}` }), [key]: id };
      const el = i != null && m.elements![i];
      if (!el || where === 'none') return;
      for (const k of Object.keys(el.faces) as Dir[]) if (where === 'element' || k === d) el.faces[k] = { ...el.faces[k]!, texture: `#${key}` };
    }, extra);
  },
  removeTexture(key: string) { this.commit('Texture retirée', (m) => { const { [key]: _, ...t } = m.textures ?? {}; m.textures = t; }); },
  usedKeys(): Set<string> { const t = this.textures(), out = new Set<string>(); const walk = (r: string) => { const k = r.replace(/^#/, ''); if (out.has(k) || !(k in t)) return; out.add(k); if (t[k].startsWith('#')) walk(t[k]); }; engine.me?.json.elements!.forEach((e) => Object.values(e.faces).forEach((f) => walk(f!.texture))); if (t.particle?.startsWith('#')) walk(t.particle); return out; },
  newTexture(name: string, size: number, color: string, where: 'none' | 'face' | 'element') {
    const me = engine.me!, ns = fullId(me.id).split(':')[0], dir = /:item\//.test(me.id) ? 'item' : 'block', b = newBuf(size, size), [r, g, k] = hexToRgb(color);
    let id = `${ns}:${dir}/${name}`;
    for (let i = 2; engine.exists(texPath(id)); i++) id = `${ns}:${dir}/${name}_${i}`;
    for (let i = 0; i < b.data.length; i += 4) b.data.set([r, g, k, 255], i);
    this.addTexture(id, where, [{ path: texPath(id), data: encodePNG(b) }]);
    return id;
  },

  // --- Fichier ---
  convert(id: string) { const path = assetPath(id, 'models'); engine.editFiles('Conversion en volume', [{ path, data: utf8(printModel(convertFlat(id, engine.json, own(path)))) }]); this.open(id); },
  /** Remplace tout le modèle par un texte JSON ; lève une erreur lisible s'il est mal formé. */
  applyText(src: string, label = 'JSON du modèle') {
    const me = engine.me!, m = parseModel(src);
    me.sel = []; me.face = null; me.hidden = new Set();
    engine.editFiles(label, [{ path: me.path, data: utf8(printModel(m)) }]);
    if (me.json.elements!.length) this.select(0);
  },
  canReset: () => !!engine.me && !!engine.vanilla?.json[engine.me.path] && engine.files.has(engine.me.path),
  reset() { const me = engine.me!; me.sel = []; me.face = null; engine.editFiles('Modèle d’origine', [{ path: me.path, data: null }]); },
  text: () => printModel(engine.me!.base),
  ownKeys: () => Object.keys(ownTextures(engine.me!.base)),
  isOwnKey: (k: string) => k in (engine.me?.base.textures ?? {}),
};
export type { ModelEdit };
engine.onModelFiles = () => modeler.reload();
