import { useEffect, useMemo, useState } from 'react';
import { checkSize } from '../core/ops';
import { engine } from '../state/engine';
import { composite } from '../core/layers';
import { db, type VersionRec } from '../state/db';
import { openDialog, setApp, toast, useApp } from '../state/store';
import { AnimSection } from './Timeline';
import { BufThumb, Select, Toggle } from './bits';

export function PropsPanel() {
  useApp((s) => s.rev.docs + s.rev.model + s.rev.frame);
  const s = useApp(), r = engine.res, p = engine.tex, d = engine.doc;
  if (!r || !p) return <div className="panel-body"><p className="empty">Ouvrez une ressource.</p></div>;
  const size = engine.size(p), props = engine.props(r.key), state = engine.stateOf(r.key), van = engine.vanillaSize(p), issues = size ? checkSize(p, size.w, size.h, engine.anim(p), van) : [];
  return <div className="panel-body props">
    <section><h3>Ressource</h3><dl>
      <dt>Nom</dt><dd>{r.name}</dd><dt>Identifiant</dt><dd><code>{r.kind === 'texture' ? r.id.replace(/^assets\/([^/]+)\/textures\/(.+)\.png$/, '$1:$2') : r.id}</code></dd><dt>Fichier</dt><dd><code>{p}</code></dd>
      <dt>Résolution</dt><dd>{size ? `${size.w} × ${size.h}` : '—'}{van && size && (van.w !== size.w || van.h !== size.h) && ` (Vanilla ${van.w} × ${van.h})`}</dd><dt>Version</dt><dd>{engine.vanilla?.label ?? '—'} · format {engine.rec?.format.major}</dd><dt>État</dt><dd>{d?.modified ? 'Modifié' : engine.files.has(p) ? 'Importé, non modifié' : 'Vanilla, non modifié'}</dd></dl>
      {issues.map((i) => <p key={i.text} className={`issue ${i.level}`}>{i.text}</p>)}
      <div className="row"><button type="button" className="btn" onClick={() => openDialog('resize')}>Changer la résolution…</button><button type="button" className="btn" disabled={!d?.modified} onClick={() => void engine.resetDoc(p)}>Revenir à l’original</button></div>
    </section>
    {engine.picks(r.key) > 1 && <section><h3>Variante aléatoire</h3><Select label="Affichée" value={state['#'] ?? '0'} options={Array.from({ length: engine.picks(r.key) }, (_, i) => [String(i), `Variante ${i + 1}`])} onChange={(x) => void engine.setState('#', x)} /></section>}
    {r.kind === 'block' && engine.canVary(r.key) && <button type="button" className="btn" onClick={() => void engine.addVariant()}>Ajouter une variante aléatoire</button>}
    {Object.keys(props).length > 0 && <section><h3>État du bloc</h3>{Object.entries(props).map(([k, v]) => <Select key={k} label={k} value={state[k]} options={v.map((x) => [x, x])} onChange={(x) => void engine.setState(k, x)} />)}</section>}
    <AnimSection path={p} />
    {engine.model.kind !== 'flat' && <section><h3>Scène 3D</h3><Select label="Autour" value={s.scene} options={{ single: 'Bloc seul', wall: 'Mur 3 × 3', floor: 'Sol 3 × 3', cube: 'Massif 3 × 3 × 3', build: 'Petite construction' }} onChange={(scene) => setApp({ scene })} /><Select label="Lumière" value={s.light} options={{ full: 'Plein jour', shade: 'Ombre', night: 'Nuit', torch: 'Torche' }} onChange={(light) => setApp({ light })} />{s.light !== 'full' && <p className="note">La lumière ne change que l’aperçu : vos couleurs restent celles choisies.</p>}</section>}
    <section><h3>Aperçu</h3>
      {engine.tintHex() && <Toggle label="Teinte du biome" hint="Herbe, feuilles et eau sont grises dans leur fichier : le jeu les colore." on={s.tint} onChange={(tint) => setApp({ tint })} />}
      <Toggle label="Ombrage Minecraft" on={s.shade} onChange={(shade) => setApp({ shade })} /><Toggle label="Mosaïque 3 × 3 en 2D" on={s.tile} onChange={(tile) => setApp({ tile })} /><Toggle label="Grille de pixels" on={s.grid} onChange={(grid) => setApp({ grid })} />
      {engine.model.kind === 'entity' && <Select label="Couche externe" value={s.outer} options={{ show: 'Visible', paint: 'Peindre dessus', hide: 'Masquée' }} onChange={(outer) => { setApp({ outer }); void engine.buildModel(); }} />}
    </section>
  </div>;
}
export function HistoryPanel() {
  const rev = useApp((s) => s.rev.history), tex = engine.tex, saving = useApp((s) => s.saving);
  const { entries, pos } = engine.history, [vs, setVs] = useState<VersionRec[]>([]);
  useEffect(() => { let on = true; if (engine.rec && tex) void db.versions(engine.rec.id, tex).then((l) => { if (on) setVs(l); }); return () => { on = false; }; }, [tex, rev, saving === 'saved']);
  return <div className="panel-body hist">
    <section className="vers"><div className="row"><h3 className="grow">Versions de {tex?.split('/').pop()?.replace('.png', '')}</h3><button type="button" className="chip" disabled={!engine.doc} onClick={() => void engine.keepVersion(tex!, 'Version gardée', false).then(() => toast('Version gardée.', 'ok'))}>Garder</button></div>
      {vs.map((v) => <button key={v.id} type="button" className="ver" onClick={() => openDialog('version', v)}><VerThumb v={v} /><span className="txt"><b>{v.label}</b><small>{new Date(v.at).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</small></span></button>)}
      {!vs.length && <p className="note">Une version est gardée à chaque séance et avant les grosses opérations.</p>}</section>
    <h3 className="steps-h">Étapes de cette séance</h3>
    <button type="button" className={pos === 0 ? 'on' : ''} onClick={() => engine.jump(0)}>État à l’ouverture</button>
    {entries.map((e, i) => <button key={e.id} type="button" className={`${i + 1 === pos ? 'on' : ''} ${i >= pos ? 'future' : ''}`} onClick={() => engine.jump(i + 1)}><span>{e.label}</span><small>{e.paths.map((p) => p.split('/').pop()!.replace('.png', '')).slice(0, 3).join(', ')}{e.paths.length > 3 && ` +${e.paths.length - 3}`}</small></button>)}
  </div>;
}
function VerThumb({ v }: { v: VersionRec }) { const b = useMemo(() => composite(engine.versionDoc(v)), [v]); return <BufThumb b={b} size={34} />; }
