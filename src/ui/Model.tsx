import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Box, Copy, Crosshair, Download, Eye, EyeOff, FileJson, FlipHorizontal2, FlipVertical2, Image, Move3d, Paintbrush, Plus, RotateCcw, RotateCw, Scaling, Trash2, Upload } from 'lucide-react';
import { DIR_LABEL, DIRS, resolveTexture, type ElementJson, type V3 } from '../core/model';
import { faceKeys, faceUV, fitAngle, flipFace, isMulti, moveEl, rotRules, safeUV, setBounds, SHAPES, sizeOf, type Shape } from '../core/modeledit';
import { fold } from '../core/frnames';
import { utf8 } from '../core/zip';
import { engine } from '../state/engine';
import { download, pickFiles } from '../state/io';
import { modeler } from '../state/modeler';
import { closeDialog, openDialog, setApp, toast, useApp } from '../state/store';
import { AsyncTex } from './Layers';
import { Btn, Dialog, Rename, Seg, Select, Toggle } from './bits';

const fail = (e: unknown) => toast((e as Error).message || String(e), 'error');
const fmt = (v: number) => String(Math.round(v * 1e4) / 1e4);
/** Champ numérique : la valeur part à la validation, les flèches avancent d'un pas. */
function Num({ label, short, value, step, onChange }: { label: string; short?: string; value: number; step: number; onChange: (v: number) => void }) {
  const [t, set] = useState<string | null>(null);
  const done = (v: string) => { const n = Number(v.replace(',', '.')); set(null); if (v.trim() && Number.isFinite(n) && n !== value) onChange(n); };
  return <label className="numf"><span aria-hidden>{short ?? label}</span><input inputMode="decimal" aria-label={label} value={t ?? fmt(value)} onChange={(e) => set(e.target.value)} onFocus={(e) => e.target.select()} onBlur={(e) => { if (t != null) done(e.target.value); }}
    onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') done(e.currentTarget.value); else if (e.key === 'Escape') set(null); else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); set(null); onChange(value + (e.key === 'ArrowUp' ? step : -step)); } }} /></label>;
}
const Trio = ({ label, v, step, names = ['X', 'Y', 'Z'], onChange }: { label: string; v: V3; step: number; names?: string[]; onChange: (i: 0 | 1 | 2, v: number) => void }) => <div className="trio"><span>{label}</span>{([0, 1, 2] as const).map((i) => <Num key={i} label={`${label} ${names[i]}`} short={names[i]} value={v[i]} step={step} onChange={(n) => onChange(i, n)} />)}</div>;

/** Barre d'options quand la vue 3D sert à modeler. */
export function ModelBar() {
  const s = useApp(), n = engine.me?.sel.length ?? 0;
  return <div className="ctx glass" role="toolbar" aria-label="Options du modèle">
    <Seg label="Poignées" value={s.gizmo} onChange={(gizmo) => setApp({ gizmo })} options={[['move', <Move3d key="m" />, 'Déplacer l’élément'], ['size', <Scaling key="s" />, 'Changer la taille'], ['pivot', <Crosshair key="p" />, 'Déplacer le point de rotation']]} />
    <label className="mini">Pas<select aria-label="Pas des déplacements" value={s.snap} onChange={(e) => setApp({ snap: +e.target.value })}>{[1, 0.5, 0.25, 0.1].map((v) => <option key={v} value={v}>{String(v).replace('.', ',')}</option>)}</select></label>
    <span className="sep" />
    <Btn tip="Dupliquer l’élément (Ctrl+D)" className="sm" disabled={!n} onClick={() => modeler.duplicate()}><Copy /></Btn>
    <Btn tip="Miroir est-ouest" className="sm" disabled={!n} onClick={() => modeler.mirror(0)}><FlipHorizontal2 /></Btn><Btn tip="Miroir nord-sud" className="sm" disabled={!n} onClick={() => modeler.mirror(2)}><FlipVertical2 /></Btn><Btn tip="Quart de tour" className="sm" disabled={!n} onClick={() => modeler.turn()}><RotateCw /></Btn>
    <Btn tip="Supprimer l’élément (Suppr)" className="sm" disabled={!n} onClick={() => modeler.remove()}><Trash2 /></Btn>
    {n > 1 && <span className="mini">{n} éléments</span>}
  </div>;
}

export function ModelPanel() {
  useApp((s) => s.rev.model + s.rev.docs + s.rev.library);
  const r = engine.res, me = engine.me, refs = modeler.refs();
  const shared = useMemo(() => (me ? modeler.sharedWith(me.id) : []), [me?.id, r?.key]);
  if (!r) return <div className="panel-body"><p className="empty">Ouvrez une ressource.</p></div>;
  if (!refs.length) return <div className="panel-body"><p className="empty">{r.kind === 'texture' ? 'Cette texture n’a pas de modèle JSON : le jeu dessine les entités, l’interface et les particules dans son propre code. Choisissez un bloc ou un objet.' : 'Le jeu dessine ce bloc dans son propre code, sans modèle JSON. Seule sa texture peut changer.'}<button type="button" className="btn" onClick={() => setApp({ tab: 'library' })}>Ouvrir la bibliothèque</button></p></div>;
  if (!me) return <div className="panel-body props"><section><h3>Modèles de « {r.name} »</h3><p className="note">Modifiez les éléments, leurs faces et leurs textures. Le modèle d’origine reste récupérable.</p>
    <div className="mlist">{refs.map((id) => <button key={id} type="button" className="act" onClick={() => (modeler.isFlat(id) ? modeler.convert(id) : modeler.open(id))}><Box /><span className="txt"><b>{id.split('/').pop()}</b><small>{modeler.isFlat(id) ? 'Objet plat : convertir en volume' : id}</small></span></button>)}</div></section></div>;
  const els = me.json.elements!;
  return <div className="panel-body props model">
    <section>
      <div className="row"><span className="grow">{refs.length > 1 ? <select aria-label="Modèle à modifier" value={me.id} onChange={(e) => (modeler.isFlat(e.target.value) ? modeler.convert(e.target.value) : modeler.open(e.target.value))}>{refs.map((id) => <option key={id} value={id}>{id.split('/').pop()}{modeler.isFlat(id) ? ' (plat)' : ''}</option>)}</select> : <code>{me.id}</code>}</span><button type="button" className="btn pri" onClick={() => modeler.close()}>Terminer</button></div>
      {shared.length > 0 && <p className="note">Aussi utilisé par {shared.slice(0, 3).join(', ')}{shared.length > 3 ? ` et ${shared.length - 3} autres` : ''} : ils changeront aussi.</p>}
    </section>
    <section><h3>Éléments <span>{els.length}</span></h3>
      <div className="els" data-testid="elements">{els.map((e, i) => <ElementRow key={i} el={e} i={i} />)}{!els.length && <p className="note">Modèle vide. Ajoutez une première forme.</p>}</div>
      <div className="chips" role="group" aria-label="Ajouter un élément">{(Object.keys(SHAPES) as Shape[]).map((k) => <button key={k} type="button" onClick={() => modeler.add(k)}><Plus /> {SHAPES[k][0]}</button>)}</div>
    </section>
    {modeler.primary() && <ElementProps el={modeler.primary()!} />}
    <Textures />
    <section><h3>Fichier</h3><div className="acts">
      <button type="button" onClick={async () => { const [f] = await pickFiles({ accept: '.json,application/json', multiple: false }); if (f) try { modeler.applyText(await f.file.text(), 'Modèle importé'); toast('Modèle importé. Vérifiez ses textures.', 'ok'); } catch (e) { fail(e); } }}><Upload /> Importer un .json</button>
      <button type="button" onClick={() => download(new Blob([utf8(modeler.text()) as BlobPart], { type: 'application/json' }), `${me.id.split('/').pop()}.json`)}><Download /> Exporter le .json</button>
      <button type="button" onClick={() => openDialog('modeljson')}><FileJson /> Voir le JSON</button>
      <button type="button" disabled={!modeler.canReset()} onClick={() => modeler.reset()}><RotateCcw /> Modèle d’origine</button></div></section>
  </div>;
}
function ElementRow({ el, i }: { el: ElementJson; i: number }) {
  const me = engine.me!, on = me.sel.includes(i), [ren, setRen] = useState(false), off = me.hidden.has(i), s = sizeOf(el);
  return <div className={`el ${on ? 'on' : ''} ${off ? 'off' : ''}`}><button type="button" className="txt" aria-pressed={on} onClick={(e) => modeler.select(i, e.shiftKey || e.ctrlKey || e.metaKey)}><Rename value={el.name ?? `Élément ${i + 1}`} editing={ren} setEditing={setRen} onDone={(name) => { modeler.select(i); modeler.editOne('Nom de l’élément', (k) => ({ ...k, name })); }} /><small className="num">{s.map(fmt).join(' × ')}</small></button>
    {on && me.sel.length === 1 && <><Btn tip="Monter" className="sm" disabled={!i} onClick={() => modeler.reorder(i, -1)}><ArrowUp /></Btn><Btn tip="Descendre" className="sm" disabled={i === me.json.elements!.length - 1} onClick={() => modeler.reorder(i, 1)}><ArrowDown /></Btn></>}
    <Btn tip={off ? 'Afficher' : 'Masquer dans l’éditeur'} className="sm" onClick={() => modeler.toggleHidden(i)}>{off ? <EyeOff /> : <Eye />}</Btn></div>;
}
function ElementProps({ el }: { el: ElementJson }) {
  const snap = useApp((s) => s.snap), size = sizeOf(el), rules = rotRules(engine.rec!.format.major), R = el.rotation, multi = isMulti(el), axis = R?.axis ?? 'y';
  const set3 = (v: V3, i: number, n: number) => v.map((k, j) => (j === i ? n : k)) as V3, origin = R?.origin ?? [8, 8, 8];
  const spin = (v: number): ElementJson['rotation'] => ({ origin, ...(R?.rescale && { rescale: true }), axis, angle: fitAngle(v, rules) });
  const angle = (label: string, value: number, key: 'angle' | 'x' | 'y' | 'z') => {
    const val = (v: number) => (key === 'angle' ? spin(v) : { ...R, [key]: fitAngle(v, rules) });
    return <div className="angle" key={key}><span>{label}</span><input type="range" aria-label={`${label}, curseur`} min={-rules.max} max={rules.max} step={rules.step || 1} value={value} style={{ '--p': `${((value + rules.max) / (2 * rules.max)) * 100}%` } as React.CSSProperties} onChange={(e) => { const v = +e.target.value, i = engine.me!.sel.at(-1)!; modeler.preview((m) => { m.elements![i] = { ...m.elements![i], rotation: val(v) }; }); }} onPointerUp={() => modeler.commit('Rotation')} onKeyUp={() => modeler.commit('Rotation')} onBlur={() => modeler.commit('Rotation')} /><Num label={label} short="°" value={value} step={rules.step || 1} onChange={(v) => modeler.editOne('Rotation', (e) => ({ ...e, rotation: val(v) }))} /></div>;
  };
  return <><section><h3>{el.name ?? 'Élément'}</h3>
    <Trio label="Position" v={el.from} step={snap} onChange={(i, n) => modeler.editOne('Position', (e) => moveEl(e, set3([0, 0, 0], i, n - e.from[i])))} />
    <Trio label="Taille" v={size} step={snap} names={['L', 'H', 'P']} onChange={(i, n) => modeler.editOne('Taille', (e) => setBounds(e, e.from, set3(e.to, i, e.from[i] + Math.max(0, n))))} />
    <Trio label="Pivot" v={origin} step={snap} onChange={(i, n) => modeler.editOne('Pivot', (e) => ({ ...e, rotation: { axis: 'y', angle: 0, ...e.rotation, origin: set3(origin, i, n) } }))} />
    <div className="row wrap"><Seg label="Axe de rotation" value={multi ? 'multi' : axis} onChange={(k) => modeler.editOne('Axe de rotation', (e) => ({ ...e, rotation: k === 'multi' ? { origin, ...(R?.rescale && { rescale: true }), x: 0, y: 0, z: 0, ...(R?.axis && { [R.axis]: R.angle ?? 0 }) } : { origin, ...(R?.rescale && { rescale: true }), axis: k, angle: fitAngle(multi ? R?.[k] ?? 0 : R?.angle ?? 0, rules) } }))} options={[['x', 'X', 'Tourner autour de l’axe est-ouest'], ['y', 'Y', 'Tourner autour de l’axe vertical'], ['z', 'Z', 'Tourner autour de l’axe nord-sud'], ...(rules.multi || multi ? [['multi', 'XYZ', 'Tourner sur les trois axes'] as ['multi', string, string]] : [])]} /><button type="button" className="link" onClick={() => modeler.editOne('Pivot', (e) => ({ ...e, rotation: { axis: 'y', angle: 0, ...e.rotation, origin: e.from.map((v, i) => (v + e.to[i]) / 2) as V3 } }))}>Centrer le pivot</button></div>
    {multi ? (['x', 'y', 'z'] as const).map((k) => angle(`Angle ${k.toUpperCase()}`, R?.[k] ?? 0, k)) : angle('Angle', R?.angle ?? 0, 'angle')}
    {rules.step > 0 && <p className="note">Cette version n’accepte que des pas de 22,5°. L’angle est libre à partir de 1.21.6.</p>}
    {R && <Toggle label="Agrandir pour remplir le bloc" hint="Utile pour les croix tournées à 45°, comme les fleurs." on={!!R.rescale} onChange={(v) => modeler.editOne('Agrandissement', (e) => { const { rescale: _, ...r } = e.rotation!; return { ...e, rotation: v ? { ...r, rescale: true } : r }; })} />}
    <Toggle label="Ombrage" on={el.shade !== false} onChange={(v) => modeler.editOne('Ombrage', (e) => { const { shade: _, ...k } = e; return v ? k : { ...k, shade: false }; })} />
  </section><Faces el={el} /></>;
}
function Faces({ el }: { el: ElementJson }) {
  const me = engine.me!, t = modeler.textures(), d = me.face, f = d && el.faces[d], keys = faceKeys(t), uv = d && f ? faceUV(el, d) : null, cur = f?.texture.replace(/^#/, '') ?? '', r = f?.rotation ?? 0;
  const turn = (by: number) => modeler.editFace('Rotation de la texture', d!, (k) => { const v = ((k.rotation ?? 0) + by + 360) % 360, { rotation: _, ...rest } = k; return v ? { ...rest, rotation: v } : rest; });
  const first = f?.texture ?? modeler.defaultTexture();
  return <section><h3>Faces</h3>
    <div className="chips" role="group" aria-label="Faces de l’élément">{DIRS.map((k) => <button key={k} type="button" className={`${d === k ? 'on' : ''} ${el.faces[k] ? '' : 'none'}`} aria-pressed={d === k} onClick={() => modeler.setFace(k)}>{DIR_LABEL[k]}</button>)}</div>
    {!d ? <p className="note">Choisissez une face ici, ou touchez-la dans la vue 3D.</p> : !f ? <><p className="note">Cette face n’existe pas : rien ne s’y dessine.</p><button type="button" className="btn" onClick={() => modeler.editFace('Face ajoutée', d, () => ({ texture: modeler.defaultTexture(), uv: safeUV(el, d) }))}><Plus /> Créer la face</button></> : <>
      <div className="row"><AsyncTex p={resolveTexture(f.texture, t) ?? 'missingno'} /><select className="grow" aria-label="Texture de la face" value={cur} onChange={(e) => modeler.editFace('Texture de la face', d, (k) => ({ ...k, texture: `#${e.target.value}` }))}>{!keys.includes(cur) && <option value={cur}>{cur} {cur in t ? '' : '(introuvable)'}</option>}{keys.map((k) => <option key={k} value={k}>{k}</option>)}</select><button type="button" className="btn" onClick={() => openDialog('texpick', { where: 'face' })}>Changer…</button></div>
      <div className="trio quad"><span>UV</span>{uv!.map((v, i) => <Num key={i} label={`UV ${['gauche', 'haut', 'droite', 'bas'][i]}`} short={['G', 'H', 'D', 'B'][i]} value={v} step={1} onChange={(n) => modeler.editFace('UV', d, (k) => ({ ...k, uv: uv!.map((x, j) => (j === i ? Math.min(16, Math.max(0, n)) : x)) as [number, number, number, number] }))} />)}</div>
      <div className="row wrap"><button type="button" className={`chip ${f.uv ? '' : 'on'}`} aria-pressed={!f.uv} title="La zone suit la taille et la position de l’élément" onClick={() => modeler.editFace('UV automatiques', d, ({ uv: _, ...k }) => (f.uv ? k : { ...k, uv: safeUV(el, d) }))}>Automatiques</button><button type="button" className="chip" onClick={() => modeler.editFace('UV', d, (k) => ({ ...k, uv: [0, 0, 16, 16] }))}>Toute la texture</button><Btn tip="Retourner la texture en largeur" className="sm" onClick={() => modeler.editFace('Texture retournée', d, (k, e) => flipFace(k, e, d, true))}><FlipHorizontal2 /></Btn><Btn tip="Retourner la texture en hauteur" className="sm" onClick={() => modeler.editFace('Texture retournée', d, (k, e) => flipFace(k, e, d, false))}><FlipVertical2 /></Btn><Btn tip="Tourner la texture d’un quart de tour" className="sm" onClick={() => turn(90)}><RotateCw /></Btn>{r > 0 && <span className="mini num">{r}°</span>}</div>
      <p className="note">En 2D, faites glisser la zone bleue pour choisir les pixels de cette face.</p>
      <Toggle label="Cachée par le bloc voisin" hint="Le jeu ne dessine pas cette face si un bloc plein la touche." on={!!f.cullface} onChange={(v) => modeler.editFace('Face cachée', d, ({ cullface: _, ...k }) => (v ? { ...k, cullface: d } : k))} />
      <Toggle label="Teintée par le biome" hint="Herbe, feuilles et eau." on={f.tintindex != null && f.tintindex >= 0} onChange={(v) => modeler.editFace('Teinte', d, ({ tintindex: _, ...k }) => (v ? { ...k, tintindex: 0 } : k))} />
      <div className="row wrap"><button type="button" className="link" onClick={() => modeler.editOne('Texture sur toutes les faces', (e) => ({ ...e, faces: Object.fromEntries(Object.entries(e.faces).map(([k, v]) => [k, { ...v!, texture: first }])) }))}>Texture sur toutes les faces</button><button type="button" className="link" onClick={() => modeler.editFace('Face retirée', d, () => null)}>Retirer la face</button></div>
    </>}
  </section>;
}
function Textures() {
  const t = modeler.textures(), used = modeler.usedKeys();
  return <section><h3>Textures du modèle</h3>
    <div className="mtex">{Object.entries(t).map(([k, v]) => <div key={k}><AsyncTex p={resolveTexture(v, t) ?? 'missingno'} /><span className="txt"><b>{k === 'particle' ? 'Particules' : k}</b><small>{v}</small></span><button type="button" className="link" aria-label={`Changer la texture ${k}`} onClick={() => openDialog('texpick', { key: k })}>Changer</button>{modeler.isOwnKey(k) && !used.has(k) && k !== 'particle' && <Btn tip={`Retirer la texture ${k}`} className="sm" onClick={() => modeler.removeTexture(k)}><Trash2 /></Btn>}</div>)}</div>
    <div className="row wrap"><button type="button" className="btn" onClick={() => openDialog('newtex')}><Plus /> Nouvelle texture</button><button type="button" className="btn" onClick={() => openDialog('texpick', { where: 'none' })}><Image /> Ajouter</button><button type="button" className="btn" onClick={() => setApp({ mode3d: 'paint', tool: 'brush' })}><Paintbrush /> Peindre</button></div>
  </section>;
}

type Where = 'none' | 'face' | 'element';
export function TexPickDialog({ data }: { data: { key?: string; where?: Where } }) {
  const [q, setQ] = useState(''), rev = useApp((s) => s.rev.library);
  const all = useMemo(() => [...new Set([...engine.files.keys(), ...Object.keys(engine.vanilla?.textures ?? {})])].filter((p) => /\/textures\/(block|item)\/.+\.png$/.test(p)).sort(), [rev]);
  const names = useMemo(() => { const m = new Map<string, string>(); for (const r of engine.lib) for (const p of r.textures) m.set(p, `${m.get(p) ?? ""} ${r.search}`); return m; }, [rev]);
  const w = fold(q).split(/\s+/).filter(Boolean), list = all.filter((p) => { const s = `${p.replace(/_/g, ' ')} ${p} ${names.get(p) ?? ''}`; return w.every((k) => s.includes(k)); });
  const choose = (p: string) => { const id = p.replace(/^assets\/([^/]+)\/textures\/(.+)\.png$/, '$1:$2'); closeDialog(); if (data.key) modeler.setTexture(data.key, id); else modeler.addTexture(id, data.where ?? 'none'); };
  return <Dialog title="Choisir une texture" wide><input type="search" aria-label="Rechercher une texture" placeholder="Pierre, oak planks…" autoFocus value={q} onChange={(e) => setQ(e.target.value)} />
    <div className="texgrid">{list.slice(0, 120).map((p) => <button key={p} type="button" title={p} onClick={() => choose(p)}><AsyncTex p={p} size={44} /><span>{p.split('/').pop()!.replace('.png', '')}</span></button>)}</div>
    <p className="note">{list.length > 120 ? `120 textures sur ${list.length} : précisez la recherche.` : `${list.length} texture${list.length > 1 ? 's' : ''}`}</p></Dialog>;
}
export function NewTexDialog() {
  const s = useApp(), me = engine.me!, [name, setName] = useState(`${me.id.split('/').pop()}_detail`), [size, setSize] = useState('16'), [color, setColor] = useState(s.primary), [where, setWhere] = useState<Where>(modeler.primary() ? 'element' : 'none'), ok = /^[a-z0-9_\-/]+$/.test(name);
  return <Dialog title="Nouvelle texture" footer={<><button type="button" className="btn" onClick={closeDialog}>Annuler</button><button type="button" className="btn pri" disabled={!ok} onClick={() => { modeler.newTexture(name, +size, color, where); closeDialog(); toast('Texture créée. Touchez « Peindre » pour dessiner dessus.', 'ok'); }}>Créer</button></>}>
    <label className="field"><span>Nom du fichier</span><input value={name} onChange={(e) => setName(e.target.value.toLowerCase().replace(/\s+/g, '_'))} /></label>{!ok && <p className="issue error">Lettres sans accent, chiffres, « _ » et « - » seulement.</p>}
    <Select label="Taille" value={size} options={['16', '32', '64', '128', '256'].map((v) => [v, `${v} × ${v}`])} onChange={setSize} />
    <label className="field"><span>Couleur de départ</span><input type="color" value={color} onChange={(e) => setColor(e.target.value)} /></label>
    <Select label="Poser sur" value={where} options={{ element: 'Tout l’élément choisi', face: 'La face choisie', none: 'Rien pour l’instant' }} onChange={setWhere} /></Dialog>;
}
export function ModelJsonDialog() {
  const [t, set] = useState(() => modeler.text()), [err, setErr] = useState('');
  return <Dialog title={engine.me!.id} wide footer={<><button type="button" className="btn" onClick={closeDialog}>Annuler</button><button type="button" className="btn pri" onClick={() => { try { modeler.applyText(t); closeDialog(); } catch (e) { setErr((e as Error).message); } }}>Appliquer</button></>}>
    <textarea className="json" aria-label="JSON du modèle" spellCheck={false} value={t} onChange={(e) => { set(e.target.value); setErr(''); }} />{err ? <p className="issue error" role="alert">{err}</p> : <p className="note">Les champs que l’éditeur ne connaît pas sont conservés.</p>}</Dialog>;
}
