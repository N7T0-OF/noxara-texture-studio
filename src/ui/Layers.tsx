import { useRef, useState } from 'react';
import { Box, ChevronDown, ChevronRight, Copy, CornerLeftDown, Eye, EyeOff, FolderPlus, GripVertical, Lock, LockOpen, Merge, MoreHorizontal, Plus, Trash2, VenetianMask, X } from 'lucide-react';
import { BLEND_MODES, type BlendMode } from '../core/blend';
import { addLayer, applyMask, childrenOf, duplicateLayer, flattenVisible, groupLayer, layerBelow, mergeDown, mergeGroup, moveLayer, patchLayer, removeLayer, ungroup, type DropPos, type Layer, type TexDoc } from '../core/layers';
import { CATEGORIES, type Category, type Resource } from '../core/library';
import { DIR_LABEL, DIRS } from '../core/model';
import { engine } from '../state/engine';
import { copyLayer, pasteLayer } from '../state/batch';
import { openMenu, setApp, toast, useApp, type MenuItem } from '../state/store';
import { tools } from '../state/tools';
import { Background } from './Actions';
import { Btn, BufThumb, Rename, ResThumb, Select, Slider } from './bits';
import { view2d } from './View2D';
import { view3d } from './View3D';

const ed = (label: string, fn: (d: TexDoc) => Partial<TexDoc> | null) => engine.edit(label, engine.tex!, fn);

/** Projet → catégorie → ressource → face → calques : toute l'arborescence du pack au même endroit. */
export function LayersPanel() {
  useApp((s) => s.rev.docs + s.rev.library);
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const open = (engine.rec?.open ?? []).map((k) => engine.byKey.get(k)).filter((r): r is Resource => !!r);
  const cats = (Object.keys(CATEGORIES) as Category[]).map((c) => [c, open.filter((r) => r.category === c)] as const).filter(([, l]) => l.length);
  return <div className="panel-body tree">
    {cats.map(([c, list]) => <section key={c}>
      <button type="button" className="cat" aria-expanded={!closed.has(c)} onClick={() => setClosed((s) => { const n = new Set(s); if (!n.delete(c)) n.add(c); return n; })}>{closed.has(c) ? <ChevronRight /> : <ChevronDown />}{CATEGORIES[c]}<span>{list.length}</span></button>
      {!closed.has(c) && list.map((r) => <ResourceNode key={r.key} r={r} />)}
    </section>)}
    <Background />
    <button type="button" className="add-res" onClick={() => setApp({ tab: 'library' })}><Plus /> Ajouter depuis la bibliothèque</button>
  </div>;
}
function ResourceNode({ r }: { r: Resource }) {
  const on = engine.res?.key === r.key, tags = engine.rec?.tags ?? {}, modified = r.textures.some((p) => tags[p]?.modified);
  const rev = useApp((s) => (on ? s.rev.docs : 0));
  return <div className={`res ${on ? 'on' : ''}`}>
    <div className="res-head">
      <button type="button" className="res-open" aria-current={on} onClick={() => void engine.openResource(r.key)}><ResThumb r={r} size={34} k={rev} /><span className="txt"><b>{r.name}</b><small>{r.kind === 'texture' ? r.id.replace(/^assets\/[^/]+\/textures\//, '') : r.id}</small></span>{modified && <i className="dot" title="Modifié" />}</button>
      <Btn tip="Retirer de la liste (les calques sont conservés)" className="sm" onClick={() => engine.closeResource(r.key)}><X /></Btn>
    </div>
    {on && <><FacePicker /><TexturePicker r={r} /><LayerStack /></>}
  </div>;
}
export function FacePicker() {
  useApp((s) => s.rev.model + s.rev.sel);
  const face = useApp((s) => s.activeFace), m = engine.model, [all, setAll] = useState(false);
  const go = (i: number) => { engine.setTex(m.quads[i].tex, i); view3d.face(i); view2d.focus(); };
  const pick = (d: (typeof DIRS)[number]) => { const list = m.quads.map((q, i) => ({ q, i })).filter((e) => e.q.dir === d); return list.find((e) => e.i === face) ?? list[0]; };
  if (m.kind === 'entity') {
    const parts = [...new Set(m.quads.map((q) => q.part))];
    return <div className="faces"><label className="field"><span>Partie</span><select value={face ?? ''} onChange={(e) => (e.target.value === '' ? setApp({ activeFace: null }) : go(+e.target.value))}><option value="">Toute la texture</option>{parts.map((p) => <option key={p} value={m.quads.findIndex((q) => q.part === p)}>{p}</option>)}</select></label></div>;
  }
  if (m.kind !== 'block') return null;
  const more = new Set(m.quads.map((q) => q.part)).size > 1;
  return <div className="faces">
    <div className="chips" role="group" aria-label="Faces du bloc">
      <button type="button" className={face == null ? 'on' : ''} aria-pressed={face == null} onClick={() => { setApp({ activeFace: null }); view3d.go('reset'); }}><Box /> Vue 3D</button>
      {DIRS.map((d) => { const e = pick(d); return <button key={d} type="button" disabled={!e} className={e && face != null && m.quads[face]?.dir === d ? 'on' : ''} aria-pressed={!!e && face != null && m.quads[face]?.dir === d} onClick={() => go(e.i)}>{DIR_LABEL[d]}</button>; })}
    </div>
    {face != null && m.quads[face] && <div className="row"><button type="button" className="link" onClick={() => tools.copyFace(face)}>Copier la face</button>{tools.faceClip && <button type="button" className="link" onClick={() => tools.pasteFace(face)}>Coller ici</button>}</div>}
    {more && <button type="button" className="link" onClick={() => setAll(!all)}>{all ? 'Masquer' : 'Détailler'} les éléments du modèle</button>}
    {all && more && <select aria-label="Face d’un élément" value={face ?? ''} onChange={(e) => go(+e.target.value)}><option value="" disabled>Choisir…</option>{m.quads.map((q, i) => <option key={i} value={i}>{q.part} · {q.dir ? DIR_LABEL[q.dir] : ''} · {q.tex.split('/').pop()}</option>)}</select>}
  </div>;
}
function TexturePicker({ r }: { r: Resource }) {
  const shown = [...new Set([...engine.model.quads.map((q) => q.tex), ...r.textures])].slice(0, 40), tags = engine.rec?.tags ?? {};
  const users = engine.tex ? [...new Set(engine.model.quads.filter((q) => q.tex === engine.tex && q.dir).map((q) => q.dir!))] : [];
  return <div className="texs">
    <div className="tex-list">{shown.map((p) => <button key={p} type="button" className={p === engine.tex ? 'on' : ''} aria-pressed={p === engine.tex} title={p} onClick={async () => { await engine.loadTexture(p); engine.setTex(p); }}><AsyncTex p={p} /><span>{p.split('/').pop()!.replace('.png', '')}</span>{tags[p]?.modified && <i className="dot" />}</button>)}</div>
    {users.length > 1 && <p className="note">Cette texture couvre {users.length} faces : les peindre les modifie ensemble.{engine.canSplit() && <button type="button" className="link" onClick={() => void engine.splitFaces()}>Rendre les faces indépendantes</button>}</p>}
  </div>;
}
export function AsyncTex({ p, size = 22 }: { p: string; size?: number }) {
  const rev = useApp((s) => s.rev.docs), b = engine.display(p), [, force] = useState(0);
  if (!b) void engine.loadTexture(p).then(() => engine.display(p) && force((n) => n + 1));
  return <BufThumb b={b} size={size} k={rev} path={p} />;
}

function LayerStack() {
  const rev = useApp((s) => s.rev.docs), d = engine.doc, [drop, setDrop] = useState<{ id: string; pos: DropPos } | null>(null), [drag, setDrag] = useState<string | null>(null), box = useRef<HTMLDivElement>(null), held = useRef<string | null>(null);
  if (!d) return <p className="note">Chargement…</p>;
  const act = engine.layer;
  const rows = (parent: string | null, depth: number): [Layer, number][] => [...childrenOf(d.layers, parent)].reverse().flatMap((l) => [[l, depth] as [Layer, number], ...(l.type === 'group' && !l.collapsed ? rows(l.id, depth + 1) : [])]);
  const at = (x: number, y: number) => {
    const el = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>('[data-layer]');
    if (!el || !box.current?.contains(el)) return null;
    const r = el.getBoundingClientRect(), f = (y - r.top) / r.height, grp = el.dataset.group === '1';
    return { id: el.dataset.layer!, pos: (grp && f > 0.25 && f < 0.75 ? 'into' : f < 0.5 ? 'above' : 'below') as DropPos };
  };
  const grip = (id: string) => ({
    onPointerDown: (e: React.PointerEvent) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); held.current = id; setDrag(id); },
    onPointerMove: (e: React.PointerEvent) => { if (held.current) setDrop(at(e.clientX, e.clientY)); },
    // La cible est relue au lâcher : un geste rapide peut finir avant que l'affichage ait suivi.
    onPointerUp: (e: React.PointerEvent) => { const from = held.current, to = from && at(e.clientX, e.clientY); held.current = null; if (from && to && to.id !== from) ed('Réorganisation des calques', (k) => ({ layers: moveLayer(k.layers, from, to.id, to.pos) })); setDrag(null); setDrop(null); },
    onPointerCancel: () => { held.current = null; setDrag(null); setDrop(null); },
  });
  const add = (group = false) => ed(group ? 'Nouveau groupe' : 'Nouveau calque', (k) => { const a = addLayer(k, { group }); return { layers: a.layers, activeId: a.id, editMask: false }; });
  const withId = (label: string, fn: (k: TexDoc, id: string) => { layers: Layer[]; id: string } | null) => act && ed(label, (k) => { const r = fn(k, act.id); return r && { layers: r.layers, activeId: r.id }; });
  const del = () => act && ed('Suppression du calque', (k) => { const layers = removeLayer(k.layers, act.id); if (!layers.length) { toast('Gardez au moins un calque.'); return null; } const near = layerBelow(k.layers, act.id)?.id; return { layers, activeId: layers.some((l) => l.id === near) ? near! : layers[layers.length - 1].id }; });
  const merge = () => {
    if (!act) return;
    const below = layerBelow(d.layers, act.id);
    if (act.type === 'group') { withId('Fusion du groupe', mergeGroup); return; }
    if (!below || below.type === 'group') { toast('Aucun calque en dessous avec lequel fusionner.'); return; }
    if (below.source) setApp({ dialog: 'confirm', dialogData: { title: 'Fusionner avec la texture originale ?', text: 'Le calque original ne sera plus séparé de votre dessin. Vous pourrez annuler.', ok: 'Fusionner', run: () => withId('Fusion vers le bas', mergeDown) } });
    else withId('Fusion vers le bas', mergeDown);
  };
  return <div className="stack" ref={box}>
    <div className="bar">
      <Btn tip="Nouveau calque" className="sm" onClick={() => add()}><Plus /></Btn><Btn tip="Nouveau groupe" className="sm" onClick={() => add(true)}><FolderPlus /></Btn>
      <Btn tip="Dupliquer le calque" className="sm" disabled={!act} onClick={() => withId('Duplication', (k, id) => duplicateLayer(k.layers, id))}><Copy /></Btn><Btn tip="Ajouter un masque" className="sm" disabled={!act || !!act.mask} onClick={() => tools.addMask()}><VenetianMask /></Btn>
      <Btn tip={act?.type === 'group' ? 'Fusionner le groupe' : 'Fusionner vers le bas'} className="sm" disabled={!act} onClick={merge}><Merge /></Btn><span className="grow" /><Btn tip="Supprimer le calque" className="sm" disabled={!act} onClick={del}><Trash2 /></Btn>
    </div>
    <div role="list" aria-label="Calques" onContextMenu={(e) => {
      e.preventDefault();
      const id = (e.target as HTMLElement).closest<HTMLElement>('[data-layer]')?.dataset.layer;
      if (!id) return;
      if (id !== d.activeId) { engine.commitFloat(); engine.touch(d.path, { activeId: id, editMask: false }); }
      openMenu(e.clientX, e.clientY, layerMenu(del, merge));
    }}>{rows(null, 0).map(([l, depth]) => <LayerRow key={l.id} l={l} d={d} depth={depth} rev={rev} grip={grip(l.id)} drop={drop?.id === l.id && drag !== l.id ? drop.pos : null} dragging={drag === l.id} />)}</div>
    {act && <LayerOptions key={act.id} l={act} />}
  </div>;
}
/** Copier, coller et appliquer un calque d'un bloc à l'autre. */
const layerMenu = (del: () => unknown, merge: () => unknown): MenuItem[] => [
  ['Copier le calque', () => { engine.layerClip = copyLayer(); toast('Calque copié avec ses réglages. Ouvrez une autre ressource pour le coller.', 'ok'); }],
  ['Coller le calque', () => engine.layerClip && pasteLayer(engine.layerClip), !engine.layerClip],
  ['Appliquer à d’autres blocs…', () => { setApp({ picked: [], tab: 'library' }); toast('Cochez les ressources, puis « Appliquer… ».'); }],
  ['Dupliquer', () => ed('Duplication', (k) => { const r = duplicateLayer(k.layers, k.activeId); return { layers: r.layers, activeId: r.id }; })],
  ['Fusionner vers le bas', merge],
  ['Supprimer', del, false, true],
];
function LayerRow({ l, d, depth, rev, grip, drop, dragging }: { l: Layer; d: TexDoc; depth: number; rev: number; grip: object; drop: DropPos | null; dragging: boolean }) {
  const on = d.activeId === l.id, [ren, setRen] = useState(false);
  const patch = (label: string, p: Partial<Layer>) => ed(label, (k) => ({ layers: patchLayer(k.layers, l.id, p) }));
  return <div role="listitem" data-layer={l.id} data-group={l.type === 'group' ? 1 : 0} data-testid="layer" className={`layer ${on ? 'on' : ''} ${drop ? 'drop-' + drop : ''} ${dragging ? 'dragging' : ''} ${l.visible ? '' : 'off'}`} style={{ paddingLeft: 4 + depth * 16 }} onClick={() => { if (!on || d.editMask) { engine.commitFloat(); engine.touch(d.path, { activeId: l.id, editMask: false }); } }}>
    <button type="button" className="grip" aria-label={`Déplacer ${l.name}`} title="Glisser pour réorganiser" {...grip}><GripVertical /></button>
    {l.clip && <CornerLeftDown className="clip" aria-label="Écrêté" />}
    {l.type === 'group' ? <button type="button" className="fold" aria-label={l.collapsed ? 'Déplier' : 'Replier'} onClick={(e) => { e.stopPropagation(); engine.touch(d.path, { layers: patchLayer(d.layers, l.id, { collapsed: !l.collapsed }) }); }}>{l.collapsed ? <ChevronRight /> : <ChevronDown />}</button> : <BufThumb b={l.buf} size={32} k={rev} />}
    {l.mask && <button type="button" className={`mask ${on && d.editMask ? 'on' : ''} ${l.maskOn === false ? 'cut' : ''}`} title="Peindre sur le masque (noir cache, blanc montre)" aria-label="Modifier le masque" onClick={(e) => { e.stopPropagation(); engine.touch(d.path, { activeId: l.id, editMask: true }); }}><BufThumb b={l.mask} size={24} k={rev} /></button>}
    <span className="txt"><Rename value={l.name} editing={ren} setEditing={setRen} onDone={(name) => patch('Renommage', { name })} />{(l.opacity < 1 || l.blend !== 'normal') && <small>{l.blend !== 'normal' && BLEND_MODES[l.blend]} {l.opacity < 1 && `${Math.round(l.opacity * 100)} %`}</small>}</span>
    <Btn tip={l.locked ? 'Déverrouiller' : 'Verrouiller'} className={`sm ${l.locked ? '' : 'dim'}`} onClick={(e) => { e.stopPropagation(); patch(l.locked ? 'Déverrouillage' : 'Verrouillage', { locked: !l.locked }); }}>{l.locked ? <Lock /> : <LockOpen />}</Btn>
    <Btn tip={l.visible ? 'Masquer' : 'Afficher'} className="sm" onClick={(e) => { e.stopPropagation(); patch(l.visible ? 'Masquage' : 'Affichage', { visible: !l.visible }); }}>{l.visible ? <Eye /> : <EyeOff />}</Btn>
  </div>;
}
function LayerOptions({ l }: { l: Layer }) {
  const [op, setOp] = useState(l.opacity), [more, setMore] = useState(false);
  if (op !== l.opacity && !document.activeElement?.matches('.layer-opts input[type=range]')) setOp(l.opacity);
  const patch = (label: string, p: Partial<Layer>) => ed(label, (k) => ({ layers: patchLayer(k.layers, l.id, p) }));
  const commit = () => { if (op !== l.opacity) patch('Opacité du calque', { opacity: op }); };
  return <div className="layer-opts">
    <Slider label="Opacité" value={op} onChange={setOp} onCommit={commit} />
    <Select<BlendMode> label="Fusion" value={l.blend} options={BLEND_MODES} onChange={(blend) => patch('Mode de fusion', { blend })} />
    <div className="row"><button type="button" className={`chip ${l.clip ? 'on' : ''}`} aria-pressed={l.clip} onClick={() => patch('Écrêtage', { clip: !l.clip })}>Écrêter</button>{l.type === 'raster' && <button type="button" className={`chip ${l.alphaLock ? 'on' : ''}`} aria-pressed={l.alphaLock} title="Ne peindre que sur les pixels déjà opaques" onClick={() => patch('Verrou alpha', { alphaLock: !l.alphaLock })}>Verrou alpha</button>}<span className="grow" /><Btn tip="Plus d’actions" className="sm" on={more} onClick={() => setMore(!more)}><MoreHorizontal /></Btn></div>
    {more && <div className="acts">
      <button type="button" onClick={() => { engine.layerClip = copyLayer(); toast('Calque copié avec ses réglages. Ouvrez une autre ressource pour le coller.', 'ok'); }}>Copier le calque</button><button type="button" disabled={!engine.layerClip} onClick={() => engine.layerClip && pasteLayer(engine.layerClip)}>Coller le calque</button>
      <button type="button" onClick={() => { setApp({ picked: [], tab: 'library' }); toast('Cochez les ressources, puis « Appliquer… ».'); }}>Appliquer à d’autres blocs…</button>
      <button type="button" onClick={() => ed('Groupement', (k) => { const r = groupLayer(k.layers, l.id); return { layers: r.layers }; })}>Mettre dans un groupe</button>
      {l.type === 'group' && <button type="button" onClick={() => ed('Dégroupement', (k) => ({ layers: ungroup(k.layers, l.id), activeId: childrenOf(k.layers, l.id)[0]?.id ?? k.layers.find((x) => x.id !== l.id)?.id ?? '' }))}>Dégrouper</button>}
      {l.mask && <><button type="button" onClick={() => patch('Masque', { maskOn: l.maskOn === false })}>{l.maskOn === false ? 'Activer' : 'Désactiver'} le masque</button>{l.type === 'raster' && <button type="button" onClick={() => ed('Application du masque', (k) => ({ layers: k.layers.map((x) => (x.id === l.id ? applyMask(x) : x)), editMask: false }))}>Appliquer le masque</button>}<button type="button" onClick={() => ed('Suppression du masque', (k) => ({ layers: patchLayer(k.layers, l.id, { mask: null }), editMask: false }))}>Supprimer le masque</button></>}
      <button type="button" onClick={() => tools.clear('Calque vidé')}>Vider le calque</button>
      <button type="button" onClick={() => setApp({ dialog: 'confirm', dialogData: { title: 'Aplatir toute la texture ?', text: 'Tous les calques visibles seront réunis en un seul, texture originale comprise. Vous pourrez annuler.', ok: 'Aplatir', run: () => ed('Aplatissement', (k) => { const r = flattenVisible(k); return { layers: r.layers, activeId: r.id, editMask: false }; }) } })}>Aplatir la texture</button>
      <button type="button" onClick={() => void engine.resetDoc(engine.tex!)}>Revenir à l’original</button>
    </div>}
  </div>;
}
