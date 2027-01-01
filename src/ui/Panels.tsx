import { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Pause, Play, Plus, Search, Trash2 } from 'lucide-react';
import { CATEGORIES, type Category, type Resource } from '../core/library';
import { editFrames, frameSize } from '../core/animation';
import { checkSize } from '../core/ops';
import { fold } from '../core/frnames';
import { engine } from '../state/engine';
import { openDialog, setApp, useApp } from '../state/store';
import { Btn, BufThumb, ResThumb, Select, Toggle } from './bits';

const ROW = 52;
/** Liste virtualisée : seules les lignes visibles existent et décodent leur vignette. */
export function LibraryPanel() {
  const rev = useApp((s) => s.rev.library), docs = useApp((s) => s.rev.docs);
  const [q, setQ] = useState(''), [cat, setCat] = useState<Category | 'all' | 'modified'>('blocks'), [top, setTop] = useState(0), [h, setH] = useState(600), box = useRef<HTMLDivElement>(null);
  const tags = engine.rec?.tags ?? {}, isMod = (r: Resource) => r.textures.some((p) => tags[p]?.modified || engine.files.get(p)?.own);
  const list = useMemo(() => {
    const w = fold(q).split(/\s+/).filter(Boolean);
    return engine.lib.filter((r) => (w.length || cat === 'all' || (cat === 'modified' ? isMod(r) : r.category === cat)) && w.every((k) => r.search.includes(k)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, cat, rev, cat === 'modified' ? docs : 0]);
  const counts = useMemo(() => { const c: Record<string, number> = {}; for (const r of engine.lib) c[r.category] = (c[r.category] ?? 0) + 1; return c; }, [rev]);
  useEffect(() => { const el = box.current!, ro = new ResizeObserver(() => setH(el.clientHeight)); ro.observe(el); return () => ro.disconnect(); }, []);
  useEffect(() => { box.current!.scrollTop = 0; setTop(0); }, [q, cat]);
  const a = Math.max(0, Math.floor(top / ROW) - 3), b = Math.min(list.length, Math.ceil((top + h) / ROW) + 3);
  const size = (r: Resource) => { const s = engine.size(r.textures[0]); return s ? `${s.w}×${s.h}` : ''; };
  return <div className="panel-body lib">
    <div className="search"><Search /><input type="search" placeholder="Terre, diamond sword, creeper…" aria-label="Rechercher une ressource" value={q} onChange={(e) => setQ(e.target.value)} /></div>
    <div className="cats" role="group" aria-label="Catégories">{([['all', 'Tout'], ['modified', 'Modifiés'], ...Object.entries(CATEGORIES)] as [Category | 'all' | 'modified', string][]).filter(([k]) => k === 'all' || k === 'modified' || counts[k]).map(([k, v]) => <button key={k} type="button" aria-pressed={cat === k} className={cat === k ? 'on' : ''} onClick={() => setCat(k)}>{v}</button>)}</div>
    <div className="vlist" ref={box} onScroll={(e) => setTop(e.currentTarget.scrollTop)} data-testid="library-list"><div style={{ height: list.length * ROW }}>
      {list.slice(a, b).map((r, i) => <button key={r.key} type="button" className={`row ${engine.res?.key === r.key ? 'on' : ''}`} style={{ top: (a + i) * ROW }} title={r.textures.join('\n')} onClick={() => void engine.openResource(r.key).then(() => setApp({ tab: 'layers' }))}>
        <ResThumb r={r} k={isMod(r) ? docs : 0} /><span className="txt"><b>{r.name}</b><small>{r.kind === 'texture' ? r.id.replace(/^assets\/[^/]+\/textures\//, '') : r.id}</small></span><span className="meta">{size(r)}{isMod(r) && <em>modifié</em>}</span>
      </button>)}
    </div>{!list.length && <p className="empty">{engine.lib.length ? 'Aucune ressource ne correspond.' : 'La bibliothèque est vide. Chargez une version de Minecraft ou importez un pack.'}{!engine.lib.length && <button type="button" className="btn" onClick={() => openDialog('vanilla')}>Charger une version</button>}</p>}</div>
    <p className="foot">{list.length} ressources · Minecraft {engine.vanilla?.label ?? engine.rec?.version ?? '—'}</p>
  </div>;
}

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
  useApp((s) => s.rev.history);
  const { entries, pos } = engine.history;
  return <div className="panel-body hist">
    <button type="button" className={pos === 0 ? 'on' : ''} onClick={() => engine.jump(0)}>État à l’ouverture</button>
    {entries.map((e, i) => <button key={e.id} type="button" className={`${i + 1 === pos ? 'on' : ''} ${i >= pos ? 'future' : ''}`} onClick={() => engine.jump(i + 1)}><span>{e.label}</span><small>{e.paths.map((p) => p.split('/').pop()!.replace('.png', '')).slice(0, 3).join(', ')}</small></button>)}
  </div>;
}
