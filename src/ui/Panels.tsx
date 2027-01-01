import { useEffect, useMemo, useState } from 'react';
import { Copy, Pause, Play, Plus, Trash2 } from 'lucide-react';
import { editFrames, frameSize } from '../core/animation';
import { checkSize } from '../core/ops';
import { engine } from '../state/engine';
import { composite } from '../core/layers';
import { db, type VersionRec } from '../state/db';
import { openDialog, setApp, toast, useApp } from '../state/store';
import { Btn, BufThumb, Select, Toggle } from './bits';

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
    {Object.keys(props).length > 0 && <section><h3>Variante du bloc</h3>{Object.entries(props).map(([k, v]) => <Select key={k} label={k} value={state[k]} options={v.map((x) => [x, x])} onChange={(x) => void engine.setState(k, x)} />)}</section>}
    <AnimSection path={p} />
    <section><h3>Aperçu</h3>
      {engine.tintHex() && <Toggle label="Teinte du biome" hint="Herbe, feuilles et eau sont grises dans leur fichier : le jeu les colore." on={s.tint} onChange={(tint) => setApp({ tint })} />}
      <Toggle label="Ombrage Minecraft" on={s.shade} onChange={(shade) => setApp({ shade })} /><Toggle label="Mosaïque 3 × 3 en 2D" on={s.tile} onChange={(tile) => setApp({ tile })} /><Toggle label="Grille de pixels" on={s.grid} onChange={(grid) => setApp({ grid })} />
      {engine.model.kind === 'entity' && <Select label="Couche externe" value={s.outer} options={{ show: 'Visible', paint: 'Peindre dessus', hide: 'Masquée' }} onChange={(outer) => { setApp({ outer }); void engine.buildModel(); }} />}
    </section>
  </div>;
}
function AnimSection({ path }: { path: string }) {
  const playing = useApp((s) => s.playing), full = useApp((s) => s.fullStrip), d = engine.doc;
  if (!d) return null;
  const a = d.anim, f = frameSize(d.w, d.h, a), cur = engine.frameInfo(path)?.index ?? 0, buf = engine.display(path);
  const set = (p: object) => engine.edit('Animation', path, (k) => ({ anim: { ...k.anim!, ...p } }));
  const frames = (op: 'duplicate' | 'remove' | 'blank') => {
    engine.edit(op === 'remove' ? 'Suppression d’une image' : 'Ajout d’une image', path, (k) => {
      if (op === 'remove' && f.count < 2) return null;
      const layers = k.layers.map((l) => ({ ...l, buf: l.buf && editFrames(l.buf, f.fh, op, cur), mask: l.mask && editFrames(l.mask, f.fh, op, cur) }));
      return { layers, h: k.h + (op === 'remove' ? -f.fh : f.fh), anim: { ...k.anim!, frames: [] } };
    });
    engine.setFrame(path, op === 'remove' ? Math.max(0, cur - 1) : cur + 1);
  };
  if (!a) return <section><h3>Animation</h3><p className="note">{d.h > d.w && d.h % d.w === 0 ? 'Cette texture est une bande verticale : activez l’animation pour la lire image par image.' : 'Transformez cette texture en animation : chaque image s’ajoute sous la précédente.'}</p><button type="button" className="btn" disabled={d.h % d.w !== 0} onClick={() => engine.edit('Animation activée', path, () => ({ anim: { frametime: 2, interpolate: false, frames: [] } }))}>Animer cette texture</button></section>;
  return <section><h3>Animation <span>{f.count} image{f.count > 1 ? 's' : ''}</span></h3>
    <div className="frames">{buf && Array.from({ length: f.count }, (_, i) => <button key={i} type="button" className={i === cur ? 'on' : ''} aria-pressed={i === cur} aria-label={`Image ${i + 1}`} onClick={() => engine.setFrame(path, i)}><FrameThumb path={path} i={i} /><span>{i + 1}</span></button>)}</div>
    <div className="row"><Btn tip={playing ? 'Pause' : 'Lire l’animation'} on={playing} onClick={() => { engine.tick = 0; setApp({ playing: !playing }); }}>{playing ? <Pause /> : <Play />}</Btn><Btn tip="Dupliquer l’image" onClick={() => frames('duplicate')}><Copy /></Btn><Btn tip="Ajouter une image vide" onClick={() => frames('blank')}><Plus /></Btn><Btn tip="Supprimer l’image" disabled={f.count < 2} onClick={() => frames('remove')}><Trash2 /></Btn></div>
    <label className="field"><span>Durée d’une image (ticks)</span><input type="number" min={1} max={1000} value={a.frametime} onChange={(e) => set({ frametime: Math.max(1, +e.target.value || 1) })} /></label>
    <Toggle label="Interpoler entre les images" on={a.interpolate} onChange={(interpolate) => set({ interpolate })} /><Toggle label="Montrer toute la bande en 2D" on={full} onChange={(fullStrip) => { setApp({ fullStrip }); engine.setFrame(path, cur); }} />
    {a.frames.length > 0 && <p className="note">Ordre personnalisé : {a.frames.map((k) => k.index + 1).join(', ')} <button type="button" className="link" onClick={() => set({ frames: [] })}>Ordre naturel</button></p>}
    <button type="button" className="link" disabled={f.count > 1} onClick={() => engine.edit('Animation retirée', path, () => ({ anim: null }))}>Retirer l’animation{f.count > 1 && ' (réduisez d’abord à une image)'}</button>
  </section>;
}
function FrameThumb({ path, i }: { path: string; i: number }) {
  const rev = useApp((s) => s.rev.docs), b = engine.display(path)!, f = frameSize(b.w, b.h, engine.anim(path));
  const part = useMemo(() => ({ ...b, id: `${b.id}-${i}`, rev: 0, h: f.fh, data: b.data.slice(i * f.fh * b.w * 4, (i + 1) * f.fh * b.w * 4) }), [b, i, f.fh, rev]);
  return <BufThumb b={part} size={34} k={rev} />;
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
