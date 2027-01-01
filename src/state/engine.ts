import { frameAt, frameSize, parseAnim, writeAnim, type AnimMeta } from '../core/animation';
import { entityQuads } from '../core/entity';
import { History } from '../core/history';
import { compositeRect, findLayer, isLocked, newDoc, type Layer, type TexDoc } from '../core/layers';
import { blockTextures, buildLibrary, itemElements, itemLayers, specialBlock, tintFor, type Resource } from '../core/library';
import { assetPath, cubeQuads, defaultState, elementQuads, MISSING, flatQuads, itemQuads, resolveModel, rotateState, splitFaces, stateModels, stateProps, variantKey, resolveTexture, type BlockStateJson, type Dir, type Model, type ModelJson, type Quad } from '../core/model';
import { textureSignature } from '../core/modeledit';
import { clipRect, cloneBuf, contentRect, fullRect, hashBuf, hexToRgb, newBuf, readRect, uid, writeRect, type Buf, type Rect } from '../core/pixels';
import { decodePNG, encodePNG, pngSize } from '../core/png';
import { adjustBuf, resizeBuf, tintBuf, type Adjust, type Float, type Interp } from '../core/ops';
import type { PixelPatch } from '../core/stroke';
import type { TexInfo } from '../core/surface';
import type { VanillaIndex } from '../core/vanilla';
import { text, utf8 } from '../core/zip';
import { db, type BufRec, type FileRec, type ProjectRec, type VersionRec } from './db';
import type { LayerClip } from './batch';
import { app, bump, setApp, toast } from './store';

interface FileMeta { size: number; w?: number; h?: number; own?: boolean }
export interface Change { path: string; data: Uint8Array | null; own?: boolean }
/** Modèle ouvert dans l'éditeur. `json` est ce qui s'affiche, `base` ce qui est enregistré. */
export interface ModelEdit { id: string; path: string; base: ModelJson; json: ModelJson; sel: number[]; face: Dir | null; hidden: Set<number> }
/** Damier rose et noir, comme dans le jeu, pour une texture introuvable. */
const NO_TEX = newBuf(16, 16);
for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) NO_TEX.data.set((x < 8) === (y < 8) ? [0, 0, 0, 255] : [248, 0, 248, 255], (y * 16 + x) * 4);
export interface FloatState { path: string; layerId: string; f: Float; before: Buf; region: Rect }

/**
 * État vivant du projet ouvert. Les pixels vivent ici, hors de React ; l'interface s'abonne aux
 * compteurs de `store.rev` et les vues aux événements `onPixels`.
 */
class Engine {
  rec: ProjectRec | null = null;
  docs = new Map<string, TexDoc>();
  files = new Map<string, FileMeta>();
  history = new History();
  lib: Resource[] = [];
  byKey = new Map<string, Resource>();
  vanilla: VanillaIndex | null = null;
  model: Model = { quads: [], kind: 'flat' };
  res: Resource | null = null;
  tex: string | null = null;
  sel: { path: string; mask: Uint8Array } | null = null;
  float: FloatState | null = null;
  /** Ajustement en cours d'aperçu sur un calque. */
  adj: { path: string; buf: Buf; before: Uint8ClampedArray; region: Rect; sel: Uint8Array | null; v: Adjust } | null = null;
  me: ModelEdit | null = null;
  onModelFiles: () => void = () => {};
  frames = new Map<string, number>();
  tick = 0;
  clipboard: Buf | null = null;
  layerClip: LayerClip | null = null;
  /** Ressources affichées par la bibliothèque : l'ordre suivi par précédent / suivant. */
  order: string[] = [];
  private opening = 0;
  private browsed: string | null = null;
  /** Dernière version mise de côté, par texture. */
  private kept = new Map<string, number>();

  private bin: Blob | null = null;
  private comp = new Map<string, Buf>();
  private src = new Map<string, Buf>();
  private orig = new Map<string, Buf | null>();
  private previews = new Map<string, Buf>();
  private pjson = new Map<string, string>();
  private jsonCache = new Map<string, unknown>();
  private animCache = new Map<string, AnimMeta | null>();
  private dirty = new Set<string>();
  private saved = new Map<string, number>();
  private timer = 0;
  private saveChain: Promise<void> = Promise.resolve();
  private listeners = new Set<(path: string, r: Rect | null) => void>();
  private unlock: (() => void) | null = null;

  onPixels(f: (path: string, r: Rect | null) => void) { this.listeners.add(f); return () => void this.listeners.delete(f); }
  private emit(path: string, r: Rect | null) { this.previews.delete(path); for (const f of this.listeners) f(path, r); }

  // --- Ouverture et fermeture ---
  async open(id: string) {
    await this.close();
    const rec = await db.project(id);
    if (!rec) throw new Error('Projet introuvable.');
    setApp({ busy: { text: 'Ouverture du projet…' } });
    try {
      const v = await db.vanilla(rec.version);
      this.vanilla = v?.index ?? null;
      this.bin = v ? (v.bin instanceof Blob ? v.bin : new Blob([v.bin])) : null;
      await db.eachFile(id, (f) => this.indexFile(f));
      this.rec = rec;
      this.rebuildLibrary();
      if (rec.brushes) {
        const have = new Set(app().brushes.map((b) => b.id));
        setApp({ brushes: [...app().brushes, ...rec.brushes.list.filter((b) => !have.has(b.id))], brushId: rec.brushes.current, primary: rec.brushes.primary, secondary: rec.brushes.secondary });
      }
      setApp({ screen: 'editor', saving: 'saved', compare: false, playing: false, tab: rec.active ? 'layers' : 'library' });
      const first = rec.active && this.byKey.has(rec.active.res) ? rec.active : null;
      if (first) await this.openResource(first.res, first.tex);
      else { const d = this.byKey.get('block:minecraft:dirt') ?? this.lib[0]; if (d) await this.openResource(d.key); }
      this.takeLock(id);
      if (!v && !this.files.size) toast('Aucune ressource Vanilla pour ce projet : chargez une version ou importez un pack.', 'info', { label: 'Charger', run: () => setApp({ dialog: 'vanilla' }) });
    } finally { setApp({ busy: null }); }
  }
  private takeLock(id: string) {
    void navigator.locks?.request(`nxts-${id}`, { ifAvailable: true }, (l) => {
      if (!l) { toast('Ce projet est déjà ouvert dans un autre onglet : les deux copies s’écraseraient.', 'error'); return; }
      return new Promise<void>((ok) => { this.unlock = ok; });
    });
  }
  async close() {
    if (this.rec) { this.commitFloat(); await this.flush(); }
    this.unlock?.();
    this.unlock = null;
    this.rec = this.res = this.tex = this.sel = this.float = this.adj = this.vanilla = this.bin = this.me = null;
    bump('library');
    setApp({ mode3d: 'paint' });
    for (const m of [this.docs, this.files, this.comp, this.src, this.orig, this.previews, this.pjson, this.jsonCache, this.animCache, this.saved, this.frames, this.byKey, this.kept]) m.clear();
    this.order = [];
    this.browsed = null;
    this.dirty.clear();
    this.history.clear();
    this.lib = [];
    this.model = { quads: [], kind: 'flat' };
  }
  private indexFile(f: FileRec) {
    this.files.set(f.path, { size: f.data.length, w: f.w, h: f.h, own: f.own });
    if (/\.(json|mcmeta)$/.test(f.path)) this.pjson.set(f.path, text(f.data));
  }
  rebuildLibrary() {
    this.jsonCache.clear();
    this.animCache.clear();
    const paths = new Set([...Object.keys(this.vanilla?.textures ?? {}), ...Object.keys(this.vanilla?.json ?? {}), ...this.files.keys(), ...Object.keys(this.rec?.tags ?? {})]);
    this.lib = buildLibrary(paths, this.json, this.vanilla?.lang ?? {});
    this.byKey = new Map(this.lib.map((r) => [r.key, r]));
    if (this.res) this.res = this.byKey.get(this.res.key) ?? this.res;
    bump('library');
  }

  // --- Ressources ---
  json = (path: string): unknown => {
    if (!this.jsonCache.has(path)) {
      const s = this.jsonText(path);
      let v: unknown = null;
      try { v = s == null ? null : JSON.parse(s); } catch { /* signalé à l'export */ }
      this.jsonCache.set(path, v);
    }
    return this.jsonCache.get(path);
  };
  jsonText(path: string): string | null { return this.pjson.get(path) ?? this.vanilla?.json[path] ?? null; }
  exists = (path: string) => this.files.has(path) || this.docs.has(path) || !!this.rec?.tags[path] || !!this.vanilla?.textures[path] || this.jsonText(path) != null;
  size(path: string): { w: number; h: number } | null {
    const d = this.docs.get(path) ?? this.rec?.tags[path] ?? this.files.get(path);
    if (d?.w && d.h) return { w: d.w, h: d.h };
    return this.vanillaSize(path);
  }
  vanillaSize(path: string) { const v = this.vanilla?.textures[path]; return v ? { w: v[2], h: v[3] } : null; }
  private async readVanilla(path: string): Promise<Buf | null> {
    const v = this.vanilla?.textures[path];
    return v && this.bin ? decodePNG(new Uint8Array(await this.bin.slice(v[0], v[0] + v[1]).arrayBuffer())) : null;
  }
  /** Image d'origine du projet : pack importé en priorité, sinon Vanilla. */
  private async readSource(path: string): Promise<Buf | null> {
    if (this.files.has(path) && this.rec) { const f = await db.file(this.rec.id, path); if (f) return decodePNG(f.data); }
    return this.readVanilla(path);
  }
  async loadTexture(path: string): Promise<void> {
    if (this.docs.has(path) || this.src.has(path) || !this.rec) return;
    const id = this.rec.id;
    if (this.rec.tags[path]) {
      const d = await db.doc(id, path, this.saved);
      if (d && this.rec?.id === id && !this.docs.has(path)) { this.docs.set(path, d); this.recomposite(path); return; }
    }
    try {
      const b = await this.readSource(path);
      if (b && this.rec?.id === id) { this.src.set(path, b); if (this.src.size > 300) this.src.delete(this.src.keys().next().value!); }
    } catch (e) { toast(`${path.split('/').pop()} : ${(e as Error).message}`, 'error'); }
  }
  private async loadOriginal(path: string) {
    const b = (await this.readVanilla(path)) ?? (await this.readSource(path).catch(() => null)), t = this.bakedTint(path);
    this.orig.set(path, b && t ? tintBuf(b, t) : b);
  }
  async original(path: string) { await this.loadOriginal(path); return this.orig.get(path) ?? null; }
  /** Tampon pour une vignette, sans garder la texture en mémoire vive. */
  async preview(path: string): Promise<Buf | null> {
    const live = this.comp.get(path) ?? this.src.get(path) ?? this.previews.get(path);
    if (live) return live;
    if (!this.rec) return null;
    let b: Buf | null = null;
    if (this.rec.tags[path]) { const d = await db.doc(this.rec.id, path); if (d) b = newBuf(d.w, d.h, compositeRect(d.layers, fullRect(d))); }
    b ??= await this.readSource(path).catch(() => null);
    if (b) { this.previews.set(path, b); if (this.previews.size > 400) this.previews.delete(this.previews.keys().next().value!); }
    return b;
  }
  /** Pixels à afficher : composition des calques, ou original en mode comparaison. */
  display(path: string): Buf | null {
    if (app().compare && this.orig.get(path)) return this.orig.get(path)!;
    return this.comp.get(path) ?? this.src.get(path) ?? (path === MISSING ? NO_TEX : null);
  }
  async setCompare(on: boolean) {
    if (on) await Promise.all([...new Set([...this.model.quads.map((q) => q.tex), this.tex!])].filter(Boolean).map((p) => this.loadOriginal(p)));
    setApp({ compare: on });
    for (const q of new Set(this.model.quads.map((k) => k.tex))) this.emit(q, null);
    if (this.tex) this.emit(this.tex, null);
  }
  anim(path: string): AnimMeta | null {
    const d = this.docs.get(path);
    if (d) return d.anim;
    if (!this.animCache.has(path)) this.animCache.set(path, parseAnim(this.jsonText(`${path}.mcmeta`)));
    return this.animCache.get(path)!;
  }
  frameInfo(path: string) {
    const b = this.display(path), a = this.anim(path);
    if (!b) return null;
    const { fw, fh, count } = frameSize(b.w, b.h, a);
    const f = app().playing && a ? frameAt(a, count, this.tick) : { index: Math.min(count - 1, this.frames.get(path) ?? 0), next: 0, mix: 0 };
    return { ...f, fw, fh, count };
  }
  setFrame(path: string, i: number) { this.frames.set(path, i); setApp({ playing: false }); bump('frame'); this.emit(path, null); }
  texInfo = (path: string): TexInfo | null => {
    const b = this.display(path), f = this.frameInfo(path);
    return b && f ? { w: f.fw, h: f.fh, oy: f.index * f.fh, alpha: (x, y) => b.data[(y * b.w + x) * 4 + 3] } : null;
  };
  /** Zone éditable de la texture : l'image d'animation courante ou toute la bande. */
  region(path: string): Rect {
    const b = this.display(path), f = this.frameInfo(path);
    if (!b || !f) return { x: 0, y: 0, w: 16, h: 16 };
    return app().fullStrip || f.count === 1 ? fullRect(b) : { x: 0, y: f.index * f.fh, w: f.fw, h: f.fh };
  }

  // --- Ressource active et modèle ---
  isModified(r?: Resource | null) { return !!r && r.textures.some((p) => this.rec?.tags[p]?.modified || this.files.get(p)?.own); }
  /** Ressource voisine dans la liste affichée, ou dans sa catégorie. */
  step(d: 1 | -1) {
    const k = this.res?.key;
    if (!k) return;
    const o = this.order.length > 1 && this.order.includes(k) ? this.order : this.lib.filter((r) => r.category === this.res!.category).map((r) => r.key), i = o.indexOf(k);
    if (o.length > 1) void this.openResource(o[(i + d + o.length) % o.length], undefined, true);
  }
  toggleFav(key: string) {
    if (!this.rec) return;
    const f = this.rec.favs ?? [];
    this.rec.favs = f.includes(key) ? f.filter((k) => k !== key) : [key, ...f];
    this.touchRec();
    bump('library');
  }
  /** Met de côté l'état actuel d'une texture ; les pixels sont copiés tout de suite. */
  keepVersion(path: string, label: string, auto = true) {
    const d = this.docs.get(path), rec = this.rec;
    if (!d || !rec || (auto && !d.modified)) return Promise.resolve();
    const pack = (b?: Buf | null): BufRec | undefined => { if (!b) return undefined; const r = contentRect(b) ?? { x: 0, y: 0, w: 0, h: 0 }; return { project: rec.id, id: b.id, w: b.w, h: b.h, x: r.x, y: r.y, cw: r.w, ch: r.h, data: readRect(b, r) }; };
    const v: VersionRec = { project: rec.id, path, id: uid(), at: Date.now(), label, auto, w: d.w, h: d.h, layers: d.layers.map((l) => ({ ...l, buf: pack(l.buf), mask: pack(l.mask) })), activeId: d.activeId, anim: d.anim };
    this.kept.set(path, Date.now());
    return db.putVersion(v).then(() => bump('history'), (e) => toast(`Version non conservée : ${e?.message ?? e}`, 'error'));
  }
  /** Reconstruit les calques d'une ancienne version, sur des tampons neufs. */
  versionDoc(v: VersionRec): Pick<TexDoc, 'w' | 'h' | 'layers' | 'activeId' | 'anim'> {
    const load = (b: BufRec | undefined) => { const o = newBuf(b?.w ?? v.w, b?.h ?? v.h); if (b?.cw) writeRect(o, { x: b.x, y: b.y, w: b.cw, h: b.ch }, new Uint8ClampedArray(b.data)); return o; };
    return { w: v.w, h: v.h, activeId: v.activeId, anim: v.anim, layers: v.layers.map((l) => ({ ...l, buf: l.type === 'raster' ? load(l.buf) : undefined, mask: l.mask ? load(l.mask) : null })) };
  }
  async restoreVersion(v: VersionRec) {
    await this.loadTexture(v.path);
    this.ensureDoc(v.path);
    void this.keepVersion(v.path, 'Avant restauration');
    this.edit('Version restaurée', v.path, () => ({ ...this.versionDoc(v), editMask: false }));
  }
  async openResource(key: string, tex?: string, browse = false) {
    const r = this.byKey.get(key);
    if (!r || !this.rec) return;
    this.commitFloat();
    const n = ++this.opening;
    if (this.me && key !== this.res?.key) { this.me = null; setApp({ mode3d: 'paint' }); }
    await Promise.all(r.textures.slice(0, 64).map((p) => this.loadTexture(p)));
    // Une ouverture plus récente a pris le relais pendant le chargement.
    if (!this.rec || n !== this.opening) return;
    this.res = r;
    if (this.browsed && this.browsed !== key && !this.isModified(this.byKey.get(this.browsed))) this.rec.open = this.rec.open.filter((k) => k !== this.browsed);
    this.browsed = browse && !this.rec.open.includes(key) ? key : null;
    this.rec.recents = [key, ...(this.rec.recents ?? []).filter((k) => k !== key)].slice(0, 40);
    if (!this.rec.open.includes(key)) this.rec.open = [...this.rec.open, key];
    await this.buildModel();
    const shown = new Set(this.model.quads.map((q) => q.tex));
    const t = tex && (shown.has(tex) || r.textures.includes(tex)) ? tex : this.model.quads.find((q) => q.dir === 'north')?.tex ?? this.model.quads[0]?.tex ?? r.textures[0];
    this.setTex(t);
    if (app().compare) await this.setCompare(true);
    this.evict();
    this.touchRec();
    bump('docs', 'library');
  }
  closeResource(key: string) {
    if (!this.rec) return;
    this.rec.open = this.rec.open.filter((k) => k !== key);
    this.touchRec();
    bump('docs');
  }
  setTex(path: string, face: number | null = null) {
    if ((this.float ?? this.adj) && (this.float ?? this.adj)!.path !== path) this.commitFloat();
    if (this.sel && this.sel.path !== path) { this.sel = null; bump('sel'); }
    const changed = this.tex !== path;
    this.tex = path;
    this.ensureDoc(path);
    if (this.rec && this.res) this.rec.active = { res: this.res.key, tex: path };
    if (app().activeFace !== face) setApp({ activeFace: face });
    if (changed) { bump('docs', 'frame'); this.touchRec(); }
  }
  stateOf(key: string): Record<string, string> {
    const bs = this.blockState(key);
    return bs ? { ...defaultState(bs), ...this.rec?.states[key] } : {};
  }
  private blockState(key: string): BlockStateJson | null { const r = this.byKey.get(key); return r?.kind === 'block' && !specialBlock(r.id) ? (this.json(assetPath(r.id, 'blockstates')) as BlockStateJson) : null; }
  props(key: string) { const bs = this.blockState(key); return bs ? stateProps(bs) : {}; }
  canVary(key: string) { return !!this.blockState(key)?.variants; }
  /** Nombre de modèles que le jeu tire au hasard pour l'état affiché. */
  picks(key: string): number { const bs = this.blockState(key), k = bs?.variants && variantKey(bs, this.stateOf(key)), v = k != null ? bs!.variants![k] : null; return Array.isArray(v) ? v.length : 1; }
  /** Duplique les textures du bloc en une variante que le jeu alternera au hasard avec les autres. */
  async addVariant() {
    const r = this.res!, bs = this.blockState(r.key), k = bs?.variants ? variantKey(bs, this.stateOf(r.key)) : null;
    if (!bs || k == null) { toast('Ce bloc n’a pas d’états simples : la variante aléatoire n’est pas possible.', 'error'); return; }
    const a = stateModels(bs, this.stateOf(r.key))[0], m = resolveModel(a.model, this.json);
    if (!m) { toast('Le modèle de ce bloc est introuvable.', 'error'); return; }
    let n = 2;
    const model = () => `${a.model.replace(/_v\d+$/, '')}_v${n}`;
    while (this.exists(assetPath(model(), 'models'))) n++;
    const textures: Record<string, string> = {}, copies = new Map<string, string>();
    for (const key of Object.keys(m.textures)) {
      const from = resolveTexture(`#${key}`, m.textures);
      if (!from) continue;
      const to = from.replace(/(_v\d+)?\.png$/, `_v${n}.png`);
      copies.set(from, to);
      textures[key] = to.replace(/^assets\/([^/]+)\/textures\/(.+)\.png$/, '$1:$2');
    }
    const json = JSON.parse(this.jsonText(assetPath(r.id, 'blockstates'))!) as BlockStateJson, v = json.variants![k];
    json.variants![k] = [...(Array.isArray(v) ? v : [v]), { ...a, model: model() }];
    const changes: Change[] = [{ path: assetPath(model(), 'models'), data: utf8(JSON.stringify({ parent: a.model, textures }, null, 2)) }, { path: assetPath(r.id, 'blockstates'), data: utf8(JSON.stringify(json, null, 2)) }];
    for (const [from, to] of copies) {
      await this.loadTexture(from);
      const d = this.docs.get(from), base = d?.layers.find((l) => l.source)?.buf ?? this.display(from);
      if (!base) continue;
      changes.push({ path: to, data: encodePNG(base) });
      const meta = writeAnim(this.jsonText(`${from}.mcmeta`), d?.anim ?? this.anim(from));
      if (meta) changes.push({ path: `${to}.mcmeta`, data: utf8(meta) });
      if (d?.modified) this.cloneDoc(d, to);
    }
    const old = this.tex!, count = (json.variants![k] as unknown[]).length;
    await this.setFiles('Variante aléatoire', changes);
    await this.setState('#', String(count - 1));
    this.setTex(copies.get(old) ?? this.model.quads[0].tex);
    this.schedule();
    toast(`Variante ${count} créée : dessinez dessus, le jeu alternera entre les ${count}.`, 'ok');
  }
  private cloneDoc(d: TexDoc, to: string) {
    const ids = new Map(d.layers.map((l) => [l.id, uid()]));
    this.docs.set(to, { ...d, path: to, activeId: ids.get(d.activeId)!, layers: d.layers.map((l) => ({ ...l, id: ids.get(l.id)!, parent: l.parent && ids.get(l.parent)!, buf: l.buf && cloneBuf(l.buf), mask: l.mask && cloneBuf(l.mask) })) });
    this.recomposite(to);
    this.rec!.tags = { ...this.rec!.tags, [to]: { modified: true, w: d.w, h: d.h, at: Date.now() } };
    this.dirty.add(to);
  }
  async setState(k: string, v: string) {
    if (!this.res || !this.rec) return;
    this.rec.states = { ...this.rec.states, [this.res.key]: { ...this.rec.states[this.res.key], [k]: v } };
    await this.buildModel();
    if (!this.model.quads.some((q) => q.tex === this.tex) && this.model.quads[0]) this.setTex(this.model.quads[0].tex);
    this.touchRec();
  }
  quadsFor(r: Resource, size: (p: string) => { w: number; h: number } | null, alpha: (p: string) => Buf | null, over: Record<string, string> = {}): Model {
    if (r.kind === 'block') {
      const sp = specialBlock(r.id);
      if (sp?.cube) return { kind: 'block', quads: cubeQuads(sp.cube) };
      if (sp?.entity) { const s = size(sp.entity), q = s && entityQuads(sp.entity, s.w, s.h); return { kind: 'entity', quads: q ? (sp.head ? q.filter((k) => /^(Tête|Coiffe)/.test(k.part ?? '')) : q) : cubeQuads(sp.entity) }; }
      const bs = this.json(assetPath(r.id, 'blockstates')) as BlockStateJson;
      const quads: Quad[] = [];
      for (const a of stateModels(bs, { ...this.stateOf(r.key), ...over })) {
        const m = resolveModel(a.model, this.json);
        if (m?.elements) quads.push(...rotateState(elementQuads(m.elements, m.textures), a.x, a.y, a.z, a.uvlock));
      }
      return { kind: 'block', quads: quads.length ? quads : cubeQuads(r.textures[0]) };
    }
    const solid = r.kind === 'item' ? itemElements(r.id, this.json) : null;
    if (solid) return { kind: 'block', quads: elementQuads(solid.elements!, solid.textures) };
    if (r.kind === 'item') return { kind: 'item', quads: itemQuads(itemLayers(r.id, this.json) ?? r.textures, (p) => {
      const b = alpha(p), i = b && frameSize(b.w, b.h, this.anim(p));
      return b && i ? { w: i.fw, h: i.fh, opaque: (x, y) => b.data[(y * b.w + x) * 4 + 3] > 25 } : null;
    }) };
    const s = size(r.id) ?? { w: 16, h: 16 }, f = frameSize(s.w, s.h, this.anim(r.id));
    const e = entityQuads(r.id, s.w, s.h);
    return e ? { kind: 'entity', quads: e } : { kind: 'flat', quads: flatQuads(r.id, f.fw, f.fh) };
  }
  /** Faces du modèle en cours d'édition, sans la rotation de l'état de bloc. */
  private editQuads(): Model {
    const me = this.me!, t = resolveModel(me.id, (p) => (p === me.path ? me.json : this.json(p)))?.textures ?? {};
    return { kind: 'block', quads: elementQuads(me.json.elements ?? [], t, MISSING).filter((q) => !me.hidden.has(q.el!)).map((q) => (q.tex === MISSING || this.exists(q.tex) ? q : { ...q, tex: MISSING })) };
  }
  /** Affiche tout de suite l'aperçu de l'éditeur. */
  showEdit() {
    const me = this.me;
    if (!me) return;
    this.model = this.editQuads();
    const last = me.sel[me.sel.length - 1], i = me.face ? this.model.quads.findIndex((q) => q.el === last && q.dir === me.face) : -1;
    setApp({ activeFace: i < 0 ? null : i });
    bump('model');
    const miss = [...new Set(this.model.quads.map((q) => q.tex))].filter((p) => p !== MISSING && !this.display(p));
    const t = i < 0 ? null : this.model.quads[i].tex;
    if (!miss.length) { if (t && t !== this.tex) this.setTex(t, i); return; }
    void Promise.all(miss.map((p) => this.loadTexture(p))).then(() => { if (this.me !== me) return; miss.forEach((p) => this.emit(p, null)); if (t && t !== this.tex && this.model.quads[i]?.tex === t) this.setTex(t, i); bump('model'); });
  }
  async buildModel() {
    if (!this.res) return;
    if (this.me) { this.around = []; this.showEdit(); return; }
    this.around = this.scenery();
    let m = this.quadsFor(this.res, (p) => this.size(p), (p) => this.display(p), this.links([0, 0, 0]));
    await Promise.all([...new Set(this.around.flatMap((a) => a.quads.map((q) => q.tex)))].map((p) => this.loadTexture(p)));
    await Promise.all([...new Set(m.quads.map((q) => q.tex))].map((p) => this.loadTexture(p)));
    if (this.me) return;
    const outer = app().outer;
    if (outer !== 'show') m = { ...m, quads: m.quads.filter((q) => !q.overlay || outer === 'paint').map((q) => ({ ...q, overlay: false })) };
    this.model = m;
    bump('model');
  }
  /** Blocs voisins de la scène, décor non peint autour du modèle. */
  around: { at: [number, number, number]; quads: Quad[] }[] = [];
  private cells(): [number, number, number][] {
    const s = app().scene, out: [number, number, number][] = [], R = [-1, 0, 1];
    if (s === 'single' || this.res?.kind !== 'block') return out;
    if (s === 'wall') for (const y of R) for (const x of R) out.push([x, y, 0]);
    else if (s === 'floor') for (const z of R) for (const x of R) out.push([x, 0, z]);
    else if (s === 'cube') for (const y of R) for (const z of R) for (const x of R) out.push([x, y, z]);
    // Petite scène : sol, angle de murs et pilier, pour juger la répétition et les raccords ensemble.
    else { for (let z = -2; z <= 2; z++) for (let x = -2; x <= 2; x++) out.push([x, 0, z]); for (const y of [1, 2, 3]) { for (let k = -2; k <= 2; k++) out.push([k, y, 2]); for (let k = -2; k <= 1; k++) out.push([-2, y, k]); } out.push([1, 1, -1]); }
    return out.filter((c) => c.some(Boolean));
  }
  /** État d'un bloc d'après ses voisins : clôtures, vitres et murs se relient comme en jeu. */
  private links(at: [number, number, number]): Record<string, string> {
    const cells = this.cells();
    if (!cells.length || !this.res) return {};
    const has = new Set([...cells, [0, 0, 0]].map((c) => c.join())), props = this.props(this.res.key), out: Record<string, string> = {};
    for (const [d, dx, dy, dz] of [['north', 0, 0, -1], ['south', 0, 0, 1], ['east', 1, 0, 0], ['west', -1, 0, 0], ['up', 0, 1, 0], ['down', 0, -1, 0]] as const) {
      const v = props[d], on = has.has([at[0] + dx, at[1] + dy, at[2] + dz].join());
      if (!v || d === 'up') continue;
      const yes = ['true', 'low', 'side'].find((k) => v.includes(k)), no = ['false', 'none'].find((k) => v.includes(k));
      if (yes && no) out[d] = on ? yes : no;
    }
    return out;
  }
  private scenery(): Engine['around'] {
    const r = this.res!, cache = new Map<string, Quad[]>(), n = this.picks(r.key);
    // Chaque voisin tire sa variante selon sa place, toujours la même : la scène ne scintille pas.
    return this.cells().map((at) => { const over = { ...this.links(at), ...(n > 1 && { '#': String(Math.abs(Math.imul(at[0] * 73 + at[1] * 19 + at[2] * 37 + 5, 2654435761) >> 16) % n) }) }, k = JSON.stringify(over); if (!cache.has(k)) cache.set(k, this.quadsFor(r, (p) => this.size(p), () => null, over).quads); return { at, quads: cache.get(k)! }; });
  }
  /** Teinte (0-1) que le jeu applique partout où cette texture est affichée, ou `null`. */
  tintOf(path: string | null): [number, number, number] | null {
    const h = app().tint ? this.tintHex() : null;
    if (!h || !path || this.model.kind !== 'block') return null;
    let on = false;
    for (const q of this.model.quads) if (q.tex === path) { if (q.tint < 0) return null; on = true; }
    return on ? (hexToRgb(h).map((v) => v / 255) as [number, number, number]) : null;
  }
  /** Teinte que le modèle Vanilla demandait et que le projet a fixée dans la texture. */
  bakedTint(path: string): [number, number, number] | null {
    const h = this.tintHex(), r = this.res, v = this.vanilla?.json;
    if (!h || !r || !v || !this.model.quads.some((q) => q.tex === path && q.tint < 0)) return null;
    const cache = new Map<string, unknown>(), get = (p: string) => { if (!cache.has(p)) cache.set(p, v[p] ? JSON.parse(v[p]) : null); return cache.get(p); }, bs = get(assetPath(r.id, 'blockstates')) as BlockStateJson | null;
    if (!bs) return null;
    const on = stateModels(bs, this.stateOf(r.key)).some((a) => { const m = resolveModel(a.model, get); return !!m?.elements && elementQuads(m.elements, m.textures).some((q) => q.tex === path && q.tint >= 0); });
    return on ? (hexToRgb(h).map((k) => k / 255) as [number, number, number]) : null;
  }
  tintHex() { return this.res ? tintFor(this.res.id) : null; }

  // --- Textures éditables ---
  ensureDoc(path: string): TexDoc | null {
    const d = this.docs.get(path);
    if (d) return d;
    const s = this.src.get(path);
    if (!s) return null;
    const doc = newDoc(path, s, this.anim(path), hashBuf(s));
    this.docs.set(path, doc);
    this.src.delete(path);
    this.comp.set(path, cloneBuf(s));
    return doc;
  }
  get doc() { return this.tex ? this.docs.get(this.tex) ?? null : null; }
  get layer(): Layer | null { const d = this.doc; return d ? findLayer(d.layers, d.activeId) ?? null : null; }
  /** Calque sur lequel dessiner, ou la raison pour laquelle c'est impossible. */
  paintTarget(path: string): { buf: Buf; alphaLock: boolean; isMask: boolean; layer: Layer } | string {
    const d = this.ensureDoc(path);
    if (!d) return 'Texture non chargée.';
    const l = findLayer(d.layers, d.activeId);
    if (!l) return 'Ajoutez un calque pour dessiner.';
    if (isLocked(d.layers, l)) return `« ${l.name} » est verrouillé.`;
    if (!l.visible) return `« ${l.name} » est masqué.`;
    if (d.editMask && l.mask) return { buf: l.mask, alphaLock: false, isMask: true, layer: l };
    if (l.type === 'group') return 'Sélectionnez un calque dans le groupe.';
    return { buf: l.buf!, alphaLock: l.alphaLock, isMask: false, layer: l };
  }
  refresh(path: string, r: Rect) {
    const d = this.docs.get(path), c = this.comp.get(path);
    if (!d || !c) return;
    const k = clipRect(r, fullRect(c));
    if (k.w && k.h) writeRect(c, k, compositeRect(d.layers, k));
    this.emit(path, k);
  }
  recomposite(path: string) {
    const d = this.docs.get(path);
    if (!d) return;
    this.comp.set(path, newBuf(d.w, d.h, compositeRect(d.layers, fullRect(d))));
    this.emit(path, null);
  }
  private sourceAnim(path: string) { return parseAnim(this.pjson.get(`${path}.mcmeta`) ?? this.vanilla?.json[`${path}.mcmeta`]); }
  private markChanged(paths: Iterable<string>) {
    for (const p of paths) {
      const d = this.docs.get(p), c = this.comp.get(p);
      if (!d || !c || !this.rec) continue;
      const modified = hashBuf(c) !== d.srcHash || JSON.stringify(d.anim) !== JSON.stringify(this.sourceAnim(p));
      if (modified !== d.modified) this.docs.set(p, { ...d, modified });
      this.rec.tags = { ...this.rec.tags, [p]: { modified, w: d.w, h: d.h, at: Date.now() } };
      this.dirty.add(p);
    }
    this.schedule();
    // Un objet extrudé dépend de la silhouette de sa texture.
    if (this.model.kind === 'item' && [...paths].some((p) => this.model.quads.some((q) => q.tex === p))) void this.buildModel();
    bump('docs', 'history');
  }

  // --- Modifications annulables ---
  pushPatches(label: string, patches: PixelPatch[]) {
    if (!patches.length) return;
    const apply = (k: 'before' | 'after') => { for (const p of patches) { writeRect(p.buf, p.rect, p[k]); this.refresh(p.path, p.rect); } this.markChanged(patches.map((p) => p.path)); };
    this.history.push({ label, paths: patches.map((p) => p.path), bytes: patches.reduce((s, p) => s + p.before.length * 2, 0), undo: () => apply('before'), redo: () => apply('after') });
    this.markChanged(patches.map((p) => p.path));
  }
  /** Modifie un tampon entier puis n'enregistre que le rectangle réellement changé. */
  editBuf(label: string, path: string, buf: Buf, next: Uint8ClampedArray) {
    const before = buf.data.slice();
    buf.data.set(next);
    this.patchFrom(label, path, buf, before);
  }
  patchFrom(label: string, path: string, buf: Buf, before: Uint8ClampedArray) {
    let x0 = buf.w, y0 = buf.h, x1 = -1, y1 = -1;
    const a = new Uint32Array(before.buffer), b = new Uint32Array(buf.data.buffer);
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { const x = i % buf.w, y = (i / buf.w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
    buf.rev++;
    if (x1 < 0) return;
    const rect = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
    this.refresh(path, rect);
    this.pushPatches(label, [{ path, buf, rect, before: readRect({ ...buf, data: before }, rect), after: readRect(buf, rect) }]);
  }
  /** Change la structure (calques, dimensions, animation) en gardant l'ancienne version pour l'annulation. */
  edit(label: string, path: string, fn: (d: TexDoc) => Partial<TexDoc> | null) {
    this.commitFloat();
    const before = this.docs.get(path) ?? this.ensureDoc(path);
    if (!before) return;
    const p = fn(before);
    if (!p) return;
    const after = { ...before, ...p };
    const put = (d: TexDoc) => { this.docs.set(path, d); this.recomposite(path); this.markChanged([path]); void this.maybeRebuild(before, after); };
    const keep = new Set(before.layers.flatMap((l) => [l.buf, l.mask]));
    const bytes = after.layers.flatMap((l) => [l.buf, l.mask]).reduce((s, b) => s + (b && !keep.has(b) ? b.data.length : 0), 0);
    this.history.push({ label, paths: [path], bytes, undo: () => put(before), redo: () => put(after) });
    put(after);
  }
  private async maybeRebuild(a: TexDoc, b: TexDoc) { if ((a.w !== b.w || a.h !== b.h || a.anim !== b.anim)) { if (this.sel) { this.sel = null; bump('sel'); } await this.buildModel(); } }
  /** Changements sans effet sur les pixels : calque actif, groupe replié. */
  touch(path: string, p: Partial<TexDoc>) {
    const d = this.docs.get(path);
    if (!d) return;
    this.docs.set(path, { ...d, ...p });
    if (this.rec?.tags[path]) { this.dirty.add(path); this.schedule(); }
    bump('docs');
  }
  undo() { if (this.adj) { this.setAdjust(null); return; } if (this.float) { this.cancelFloat(); return; } this.after(this.history.undo(), 'Annulé'); }
  redo() { this.commitFloat(); this.after(this.history.redo(), 'Rétabli'); }
  jump(pos: number) { this.commitFloat(); while (this.history.pos > pos) this.history.undo(); while (this.history.pos < pos) this.history.redo(); bump('history', 'docs'); }
  private after(e: ReturnType<History['undo']>, verb: string) {
    if (!e) return;
    bump('history', 'docs');
    if (e.res && e.res !== this.res?.key) { const r = this.byKey.get(e.res); if (r) { void this.openResource(r.key); toast(`${verb} : ${e.label} — ${r.name}`); } return; }
    // L'étape annulée concerne une autre ressource : on l'affiche, sinon le changement serait invisible.
    if (e.paths.length && !e.paths.some((p) => p === this.tex || this.model.quads.some((q) => q.tex === p))) {
      const r = this.rec?.open.map((k) => this.byKey.get(k)).find((k) => k?.textures.includes(e.paths[0]));
      if (r) { void this.openResource(r.key, e.paths[0]); toast(`${verb} : ${e.label} — ${r.name}`); }
    }
  }

  setSel(mask: Uint8Array | null) { this.sel = mask && this.tex ? { path: this.tex, mask } : null; bump('sel'); }

  // --- Transformation flottante ---
  commitFloat() {
    this.commitAdjust();
    const s = this.float;
    if (!s) return;
    this.float = null;
    const d = this.docs.get(s.path), l = d && findLayer(d.layers, s.layerId);
    const buf = l && (d.editMask && l.mask ? l.mask : l.buf);
    if (buf) this.patchFrom('Transformation', s.path, buf, s.before.data);
    this.setSel(null);
  }
  /** Aperçu en direct ; `null` rend au calque son état de départ. */
  setAdjust(v: Adjust | null) {
    if (!this.adj) {
      if (!v || !this.tex) return;
      this.commitFloat();
      const t = this.paintTarget(this.tex);
      if (typeof t === 'string') { toast(t); return; }
      this.adj = { path: this.tex, buf: t.buf, before: t.buf.data.slice(), region: this.region(this.tex), sel: this.sel?.path === this.tex ? this.sel.mask : null, v };
    }
    const s = this.adj;
    s.buf.data.set(v ? adjustBuf({ ...s.buf, data: s.before }, v, s.region, s.sel) : s.before);
    s.buf.rev++;
    if (v) s.v = v; else this.adj = null;
    this.refresh(s.path, s.region);
    bump('sel');
  }
  commitAdjust() {
    const s = this.adj;
    if (!s) return;
    this.adj = null;
    this.patchFrom('Ajustements', s.path, s.buf, s.before);
    bump('sel');
  }
  cancelFloat() {
    const s = this.float;
    if (!s) return;
    this.float = null;
    const d = this.docs.get(s.path), l = d && findLayer(d.layers, s.layerId), buf = l && (d.editMask && l.mask ? l.mask : l.buf);
    if (buf) { buf.data.set(s.before.data); buf.rev++; this.refresh(s.path, fullRect(buf)); }
    bump('sel');
  }

  // --- Fichiers du projet (modèles, packs importés) ---
  /** Met à jour les fichiers en mémoire tout de suite, puis la base locale, dans l'ordre des appels. */
  private storeFiles(list: Change[]) {
    const rec = this.rec!;
    const add = list.filter((c) => c.data).map((c): FileRec => { const s = pngSize(c.data!); return { project: rec.id, path: c.path, data: c.data!, w: s?.w, h: s?.h, own: c.own ?? true }; });
    const del = list.filter((c) => !c.data).map((c) => c.path);
    for (const p of del) {
      this.files.delete(p); this.pjson.delete(p); this.src.delete(p);
      // Une texture créée puis annulée ne doit pas laisser de trace dans la bibliothèque.
      if (rec.tags[p] && !rec.tags[p].modified) { const { [p]: _, ...tags } = rec.tags; rec.tags = tags; }
    }
    add.forEach((f) => this.indexFile(f));
    for (const c of list) this.jsonCache.delete(c.path);
    this.saveChain = this.saveChain.then(async () => { if (add.length) await db.putFiles(add); if (del.length) await db.deleteFiles(rec.id, del); }).catch((e) => toast(`Sauvegarde impossible : ${e?.message ?? e}`, 'error'));
    this.touchRec();
    if (this.me && list.some((c) => c.path === this.me!.path)) this.onModelFiles();
    return this.saveChain;
  }
  async setFiles(label: string, changes: Change[]) {
    const rec = this.rec!, old: Change[] = [];
    await this.saveChain;
    for (const c of changes) { const f = await db.file(rec.id, c.path); old.push({ path: c.path, data: f?.data ?? null, own: f?.own }); }
    const put = async (list: Change[]) => {
      const t = this.tex;
      await this.storeFiles(list);
      this.rebuildLibrary();
      if (this.res) { await Promise.all(this.res.textures.map((p) => this.loadTexture(p))); await this.buildModel(); if (!this.model.quads.some((q) => q.tex === t) && this.model.quads[0]) this.setTex(this.model.quads[0].tex); }
      bump('docs');
    };
    this.history.push({ label, paths: [], res: this.res?.key, bytes: changes.reduce((s, c) => s + (c.data?.length ?? 0), 0), undo: () => void put(old), redo: () => void put(changes) });
    await put(changes);
  }
  /** Comme `setFiles`, mais immédiat : modèles JSON et textures toutes neuves de l'éditeur de modèles. */
  editFiles(label: string, changes: Change[]) {
    const old = changes.map((c): Change => { const t = this.files.has(c.path) ? this.pjson.get(c.path) : undefined; return { path: c.path, data: t === undefined ? null : utf8(t), own: this.files.get(c.path)?.own }; });
    const sig = () => changes.map((c) => (c.path.endsWith('.json') ? (this.pjson.has(c.path) ? textureSignature(this.json(c.path) as ModelJson) : '') : String(this.files.has(c.path)))).join('|');
    const put = (list: Change[]) => {
      this.orig.clear();
      const was = sig();
      void this.storeFiles(list);
      if (sig() !== was) this.rebuildLibrary();
      void this.buildModel();
      if (list.some((c) => !c.data && c.path === this.tex) && this.model.quads[0]) this.setTex(this.model.quads[0].tex);
      bump('docs', 'history');
    };
    this.history.push({ label, paths: [], res: this.res?.key, bytes: changes.reduce((s, c) => s + (c.data?.length ?? 0), 0), undo: () => put(old), redo: () => put(changes) });
    put(changes);
  }
  canSplit(): boolean {
    if (this.res?.kind !== 'block' || specialBlock(this.res.id)) return false;
    const by = new Map<string, Set<string>>();
    for (const q of this.model.quads) if (q.dir) by.set(q.tex, (by.get(q.tex) ?? new Set()).add(q.dir));
    return [...by.values()].some((s) => s.size > 1);
  }
  /** Donne à chaque face sa propre texture, en gardant les calques déjà dessinés. */
  async splitFaces() {
    const r = this.res!;
    const a = stateModels(this.blockState(r.key)!, this.stateOf(r.key))[0];
    const m = resolveModel(a.model, this.json), s = m && splitFaces(r.id, m);
    if (!s) return;
    const changes: { path: string; data: Uint8Array | null }[] = [{ path: assetPath(a.model, 'models'), data: utf8(JSON.stringify(s.model, null, 2)) }];
    for (const c of s.copies) {
      await this.loadTexture(c.from);
      const d = this.ensureDoc(c.from), base = d?.layers.find((l) => l.source)?.buf ?? this.display(c.from);
      if (!base) continue;
      changes.push({ path: c.to, data: encodePNG(base) });
      const meta = writeAnim(this.jsonText(`${c.from}.mcmeta`), d?.anim ?? null);
      if (meta) changes.push({ path: `${c.to}.mcmeta`, data: utf8(meta) });
      if (d?.modified) this.cloneDoc(d, c.to);
    }
    await this.setFiles('Faces indépendantes', changes);
    this.setTex(this.model.quads.find((q) => q.dir === 'north')?.tex ?? this.model.quads[0].tex);
    this.schedule();
    toast('Chaque face a maintenant sa propre texture.', 'ok');
  }
  /** Ajoute des textures toutes neuves ou importées, sans passer par l'historique (import en masse). */
  async addFiles(files: { path: string; data: Uint8Array }[]) {
    const recs = files.map((f): FileRec => { const s = pngSize(f.data); return { project: this.rec!.id, path: f.path, data: f.data, w: s?.w, h: s?.h }; });
    for (let i = 0; i < recs.length; i += 200) await db.putFiles(recs.slice(i, i + 200));
    for (const f of recs) {
      this.indexFile(f);
      // Texture ouverte mais jamais retouchée : elle repart du nouveau fichier.
      if (!this.rec!.tags[f.path]) { this.docs.delete(f.path); this.comp.delete(f.path); }
      this.src.delete(f.path); this.orig.delete(f.path);
      this.emit(f.path, null);
    }
  }
  /** Repart de la source ; annulable, les calques restent dans l'historique. */
  async resetDoc(path: string) {
    let s = await this.readSource(path);
    const t = this.bakedTint(path);
    if (s && t) s = tintBuf(s, t);
    if (!s) { toast('Cette texture n’a pas de source à restaurer.', 'error'); return; }
    void this.keepVersion(path, 'Avant retour à l’original');
    this.edit('Retour à l’original', path, () => { const { layers, activeId, w, h, anim } = newDoc(path, s, this.sourceAnim(path), ''); return { layers, activeId, w, h, anim, srcHash: t ? 'teinte' : hashBuf(s), editMask: false }; });
  }
  /** Oublie une texture du projet avant son remplacement par un import. */
  async dropDoc(path: string) {
    if (!this.rec) return;
    await this.flush();
    await this.loadTexture(path);
    await this.keepVersion(path, 'Avant remplacement par un import');
    this.docs.delete(path); this.comp.delete(path); this.dirty.delete(path); this.src.delete(path);
    const { [path]: _, ...tags } = this.rec.tags;
    this.rec.tags = tags;
    await db.deleteDoc(this.rec.id, path);
    await this.loadTexture(path);
    if (this.tex === path) this.ensureDoc(path);
    await this.buildModel();
    this.emit(path, null);
    this.touchRec();
    bump('docs', 'library');
  }
  /** Copie des fichiers et leurs calques à un nouvel emplacement ; les anciens restent en place. */
  async carry(moves: { from: string; to: string }[]) {
    const rec = this.rec!, recs: FileRec[] = [];
    for (const m of moves) {
      for (const x of ['', '.mcmeta']) { const f = await db.file(rec.id, m.from + x); if (f) recs.push({ ...f, path: m.to + x }); }
      const d = rec.tags[m.from]?.modified ? this.docs.get(m.from) ?? (await db.doc(rec.id, m.from)) : null;
      if (d) this.cloneDoc(d, m.to);
    }
    if (recs.length) { await db.putFiles(recs); recs.forEach((f) => this.indexFile(f)); }
    this.jsonCache.clear();
    this.schedule();
    await this.flush();
    await this.reloadAfterImport();
  }
  async reloadAfterImport() {
    this.history.clear();
    this.rebuildLibrary();
    const k = this.res?.key;
    if (k && this.byKey.has(k)) await this.openResource(k, this.tex ?? undefined); else if (this.lib[0]) await this.openResource(this.lib[0].key);
    bump('history');
  }
  resize(path: string, fw: number, fh: number, mode: Interp) {
    const d = this.ensureDoc(path);
    if (!d) return;
    const f = frameSize(d.w, d.h, d.anim), w = Math.round((d.w / f.fw) * fw), h = fh * Math.round(d.h / f.fh), n = Math.round(d.h / f.fh);
    if (w === d.w && h === d.h) return;
    const rs = (b: Buf) => resizeBuf(b, w, h, mode, n);
    void this.keepVersion(path, 'Avant changement de résolution');
    this.edit(`Résolution ${fw}×${fh}`, path, () => ({
      w, h, layers: d.layers.map((l) => ({ ...l, buf: l.buf && rs(l.buf), mask: l.mask && rs(l.mask) })),
      anim: d.anim && { ...d.anim, width: d.anim.width && fw, height: d.anim.height && fh },
    }));
  }

  // --- Sauvegarde ---
  touchRec() { if (this.rec) this.schedule(); }
  private schedule() {
    setApp({ saving: 'dirty' });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), 450) as unknown as number;
  }
  flush(): Promise<void> {
    clearTimeout(this.timer);
    if (!this.rec || app().saving === 'saved') return this.saveChain;
    const docs = [...this.dirty].map((p) => this.docs.get(p)!).filter(Boolean);
    this.dirty.clear();
    const rec = this.rec, s = app();
    rec.updatedAt = Date.now();
    rec.brushes = { list: s.brushes.filter((b) => !b.builtin), current: s.brushId, primary: s.primary, secondary: s.secondary };
    setApp({ saving: 'saving' });
    const snap = { ...rec };
    // La transaction démarre tout de suite, même page en cours de fermeture, sauf si une autre est en vol.
    // Une version est gardée au début de chaque séance, puis toutes les dix minutes de travail.
    const keep = (p: string) => { const t = this.kept.get(p), now = Date.now(); if (t && now - t < 600_000) return null; this.kept.set(p, now); return t ? 'Automatique' : 'Avant cette séance'; };
    const run = () => db.putDocs(snap, docs, this.saved, keep);
    this.saveChain = this.saveChain.then(run).then(() => { if (app().saving === 'saving') setApp({ saving: 'saved' }); }, (e) => {
      docs.forEach((d) => this.dirty.add(d.path));
      setApp({ saving: 'error' });
      toast(e?.name === 'QuotaExceededError' ? 'Espace de stockage du navigateur plein. Exportez votre projet puis supprimez d’anciens projets.' : `Sauvegarde impossible : ${e?.message ?? e}`, 'error', { label: 'Réessayer', run: () => { setApp({ saving: 'dirty' }); void this.flush(); } });
    });
    return this.saveChain;
  }
  private evict() {
    const keep = new Set([...this.model.quads.map((q) => q.tex), this.tex, ...this.dirty]);
    for (const p of [...this.docs.keys()]) {
      if (this.docs.size <= 24) break;
      if (keep.has(p) || this.history.uses(p)) continue;
      this.docs.delete(p);
      this.comp.delete(p);
    }
    if (this.orig.size > 64) this.orig.clear();
  }
  /** Textures utilisées par une ressource, pour l'arborescence des calques. */
  texturesOf(r: Resource) { return r.kind === 'block' ? blockTextures(r.id, this.json).filter((p) => this.exists(p)) : r.textures; }
}
export const engine = new Engine();
if (typeof window !== 'undefined') {
  const save = () => { if (engine.rec) void engine.flush(); };
  addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') save(); });
  addEventListener('beforeunload', (e) => { if (engine.rec && app().saving !== 'saved') { save(); e.preventDefault(); } });
}
