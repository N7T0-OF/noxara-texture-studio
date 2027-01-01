import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckSquare, ChevronLeft, ChevronRight, LayoutGrid, List, Pin, PinOff, Search, Star, TriangleAlert, X } from 'lucide-react';
import { CATEGORIES, type Category, type Resource } from '../core/library';
import { BLEND_MODES, type BlendMode } from '../core/blend';
import { fold } from '../core/frnames';
import { applyColor, applyLayer, copyLayer, FACES, resetMany, targets, type Faces, type LayerClip } from '../state/batch';
import { engine } from '../state/engine';
import { planExport } from '../state/io';
import { closeDialog, openDialog, openMenu, setApp, toast, useApp, type LibCat, type MenuItem } from '../state/store';
import { AsyncTex } from './Layers';
import { Btn, Dialog, ResThumb, Seg, Select, Slider } from './bits';

const fail = (e: unknown) => toast((e as Error).message || String(e), 'error');
const ROW = 52;
const subtitle = (r: Resource) => (r.kind === 'texture' ? r.id.replace(/^assets\/[^/]+\/textures\//, '') : r.id);
/** Textures ayant un problème détecté, recalculées après chaque modification enregistrée. */
function useProblems() {
  const docs = useApp((s) => s.rev.docs), lib = useApp((s) => s.rev.library), [set, put] = useState<Map<string, 'error' | 'warn'>>(new Map());
  useEffect(() => { const t = setTimeout(() => { if (!engine.rec) return; const m = new Map<string, 'error' | 'warn'>(); for (const i of planExport('changes').issues) if (i.path && i.level !== 'info' && m.get(i.path) !== 'error') m.set(i.path, i.level); put((o) => (o.size === m.size && [...m].every(([k, v]) => o.get(k) === v) ? o : m)); }, 400); return () => clearTimeout(t); }, [docs, lib]);
  return set;
}
const lastEdit = (r: Resource) => Math.max(0, ...r.textures.map((p) => (engine.rec?.tags[p]?.modified ? engine.rec.tags[p].at ?? 1 : 0)));
export const resourceMenu = (r: Resource): MenuItem[] => [
  ['Ouvrir', () => engine.openResource(r.key)],
  [engine.rec?.favs?.includes(r.key) ? 'Retirer des favoris' : 'Ajouter aux favoris', () => engine.toggleFav(r.key)],
  ['Sélectionner plusieurs ressources', () => setApp({ picked: [r.key], tab: 'library', panelOpen: true })],
  ['Appliquer le calque actif ici…', () => openDialog('apply', [r.key]), !engine.layer],
  ['Copier l’identifiant', () => navigator.clipboard?.writeText(r.id).then(() => toast('Identifiant copié.', 'ok'), () => toast(r.id))],
  ['Revenir à l’original', () => resetMany([r.key]).then((n) => toast(`${n} texture(s) remise(s) à l’original. Vous pouvez annuler.`), fail), !engine.isModified(r)],
];
/** Clic droit, ou doigt maintenu. */
const menuOn = (items: () => MenuItem[]) => ({ onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); openMenu(e.clientX, e.clientY, items()); } });

/** Bibliothèque virtualisée, en liste ou en grille : seules les vignettes visibles existent. */
export function LibraryPanel() {
  const rev = useApp((s) => s.rev.library), docs = useApp((s) => s.rev.docs), { libView, libSize, libStay, libCat: cat, libQ: q, picked } = useApp(), bad = useProblems();
  const [top, setTop] = useState(0), [box, setBox] = useState({ w: 280, h: 600 }), ref = useRef<HTMLDivElement>(null), favs = engine.rec?.favs ?? [], recents = engine.rec?.recents ?? [];
  const level = (r: Resource) => { let l = ''; for (const p of r.textures) { const v = bad.get(p); if (v === 'error') return 'error'; if (v) l = v; } return l; };
  const list = useMemo(() => {
    const w = fold(q).split(/\s+/).filter(Boolean), hit = (r: Resource) => w.every((k) => r.search.includes(k));
    const pool = w.length && cat !== 'favs' && cat !== 'modified' && cat !== 'bad' ? engine.lib
      : cat === 'favs' ? favs.map((k) => engine.byKey.get(k)).filter((r): r is Resource => !!r)
      : cat === 'recent' ? recents.map((k) => engine.byKey.get(k)).filter((r): r is Resource => !!r)
      : cat === 'modified' ? engine.lib.filter((r) => engine.isModified(r)).sort((a, b) => lastEdit(b) - lastEdit(a))
      : cat === 'bad' ? engine.lib.filter((r) => level(r)) : cat === 'all' ? engine.lib : engine.lib.filter((r) => r.category === cat);
    return pool.filter(hit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, cat, rev, bad, cat === 'modified' || cat === 'recent' ? docs : 0]);
  // « Récents » bouge à chaque ouverture : il ne sert pas d'ordre de parcours.
  useEffect(() => { if (cat !== 'recent') engine.order = list.map((r) => r.key); }, [list, cat]);
  const counts = useMemo(() => { const c: Record<string, number> = {}; for (const r of engine.lib) c[r.category] = (c[r.category] ?? 0) + 1; return c; }, [rev]);
  useEffect(() => { const el = ref.current!, ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight })); ro.observe(el); return () => ro.disconnect(); }, []);
  const grid = libView === 'grid', cols = grid ? Math.max(1, Math.floor(box.w / (libSize + 16))) : 1, rowH = grid ? libSize + 38 : ROW, cw = box.w / cols;
  // La ressource ouverte reste visible quand on change de liste ou de présentation.
  useEffect(() => { const i = list.findIndex((r) => r.key === engine.res?.key), y = i < 0 || q ? 0 : Math.max(0, Math.floor(i / cols) * rowH - box.h / 2 + rowH / 2); ref.current!.scrollTop = y; setTop(y); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [q, cat, grid, libSize]);
  useEffect(() => { const i = list.findIndex((r) => r.key === engine.res?.key), el = ref.current!; if (i < 0) return; const y = Math.floor(i / cols) * rowH; if (y < el.scrollTop) el.scrollTop = y; else if (y + rowH > el.scrollTop + el.clientHeight) el.scrollTop = y + rowH - el.clientHeight; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [engine.res?.key]);
  const a = Math.max(0, Math.floor(top / rowH) - 2) * cols, b = Math.min(list.length, (Math.ceil((top + box.h) / rowH) + 2) * cols);
  const size = (r: Resource) => { const s = engine.size(r.textures[0]); return s ? `${s.w}×${s.h}` : ''; };
  const toggle = (k: string) => setApp({ picked: picked!.includes(k) ? picked!.filter((x) => x !== k) : [...picked!, k] });
  const open = (r: Resource) => (picked ? toggle(r.key) : void engine.openResource(r.key).then(() => { if (!libStay) setApp({ tab: 'layers' }); }));
  const SCOPES: [LibCat, string][] = [['all', 'Tout'], ['favs', `Favoris${favs.length ? ` ${favs.length}` : ''}`], ['recent', 'Récents'], ['modified', 'Modifiés'], ...(bad.size || cat === 'bad' ? [['bad', `À corriger ${bad.size}`] as [LibCat, string]] : []), ...(Object.entries(CATEGORIES) as [Category, string][]).filter(([k]) => counts[k])];
  return <div className="panel-body lib">
    <div className="search"><Search /><input type="search" placeholder="Terre, diamond sword, creeper…" aria-label="Rechercher une ressource" value={q} onChange={(e) => setApp({ libQ: e.target.value })} /></div>
    <div className="cats" role="group" aria-label="Catégories">{SCOPES.map(([k, v]) => <button key={k} type="button" aria-pressed={cat === k} className={cat === k ? 'on' : ''} onClick={() => setApp({ libCat: k })}>{v}</button>)}</div>
    <div className="libbar"><Seg label="Présentation" value={libView} onChange={(libView) => setApp({ libView })} options={[['list', <List key="l" />, 'Liste'], ['grid', <LayoutGrid key="g" />, 'Grille']]} />
      {grid && <input type="range" aria-label="Taille des vignettes" min={44} max={144} step={4} value={libSize} style={{ '--p': `${libSize - 44}%` } as React.CSSProperties} onChange={(e) => setApp({ libSize: +e.target.value })} />}<span className="grow" />
      <Btn tip="Sélectionner plusieurs ressources" className="sm" on={!!picked} onClick={() => setApp({ picked: picked ? null : [] })}><CheckSquare /></Btn>
      <Btn tip={libStay ? 'La bibliothèque reste ouverte' : 'Garder la bibliothèque ouverte après un choix'} className="sm" on={libStay} onClick={() => setApp({ libStay: !libStay })}>{libStay ? <Pin /> : <PinOff />}</Btn></div>
    <div className={`vlist ${grid ? 'asgrid' : ''}`} ref={ref} onScroll={(e) => setTop(e.currentTarget.scrollTop)} data-testid="library-list"><div style={{ height: Math.ceil(list.length / cols) * rowH }}>
      {list.slice(a, b).map((r, n) => {
        const i = a + n, mod = engine.isModified(r), lv = level(r), fav = favs.includes(r.key), sel = picked?.includes(r.key), cls = `${engine.res?.key === r.key ? 'on' : ''} ${sel ? 'picked' : ''}`;
        const marks = <>{fav && <Star className="fav" aria-label="Favori" />}{lv && <TriangleAlert className={lv} aria-label={lv === 'error' ? 'Erreur' : 'Avertissement'} />}</>;
        return grid ? <button key={r.key} type="button" aria-pressed={picked ? !!sel : undefined} className={`cell ${cls}`} style={{ top: Math.floor(i / cols) * rowH, left: (i % cols) * cw, width: cw, height: rowH }} title={`${r.name}\n${subtitle(r)}`} onClick={() => open(r)} {...menuOn(() => resourceMenu(r))}>
          <ResThumb r={r} size={libSize} k={mod ? docs : 0} /><span>{r.name}</span><i className="marks">{mod && <i className="dot" title="Modifié" />}{marks}</i></button>
          : <button key={r.key} type="button" aria-pressed={picked ? !!sel : undefined} className={`row ${cls}`} style={{ top: i * ROW }} title={r.textures.join('\n')} onClick={() => open(r)} {...menuOn(() => resourceMenu(r))}>
            <ResThumb r={r} k={mod ? docs : 0} /><span className="txt"><b>{r.name}</b><small>{subtitle(r)}</small></span><span className="marks">{marks}</span><span className="meta">{size(r)}{mod && <em>modifié</em>}</span></button>;
      })}
    </div>{!list.length && <p className="empty">{!engine.lib.length ? 'La bibliothèque est vide. Chargez une version de Minecraft ou importez un pack.' : cat === 'favs' && !q ? 'Aucun favori. Touchez l’étoile près du nom de la ressource ouverte.' : cat === 'modified' && !q ? 'Rien de modifié pour l’instant.' : 'Aucune ressource ne correspond.'}{!engine.lib.length && <button type="button" className="btn" onClick={() => openDialog('vanilla')}>Charger une version</button>}</p>}</div>
    {picked ? <div className="pickbar"><div className="row"><b className="grow">{picked.length} sélectionnée{picked.length > 1 ? 's' : ''}</b><button type="button" className="link" onClick={() => setApp({ picked: [...new Set([...picked, ...list.map((r) => r.key)])] })}>Tout ({list.length})</button><button type="button" className="link" disabled={!picked.length} onClick={() => setApp({ picked: [] })}>Aucune</button><Btn tip="Quitter la sélection" className="sm" onClick={() => setApp({ picked: null })}><X /></Btn></div>
      <div className="row wrap"><button type="button" className="btn pri" disabled={!picked.length} onClick={() => openDialog('apply', picked)}>Appliquer…</button><button type="button" className="btn" disabled={!picked.length} onClick={() => openDialog('export', picked)}>Exporter</button><button type="button" className="btn" disabled={!picked.some((k) => engine.isModified(engine.byKey.get(k)))} onClick={() => resetMany(picked).then((n) => toast(`${n} texture(s) remise(s) à l’original. Vous pouvez annuler.`), fail)}>Original</button></div></div>
      : <p className="foot">{list.length} ressource{list.length > 1 ? 's' : ''} · Minecraft {engine.vanilla?.label ?? engine.rec?.version ?? '—'}</p>}
  </div>;
}
/** Précédente, favorite, suivante : toujours à portée dans la barre du bas. */
export function ResNav() {
  useApp((s) => s.rev.library + s.rev.docs);
  const r = engine.res, fav = !!r && !!engine.rec?.favs?.includes(r.key);
  return <span className="resnav"><Btn tip="Ressource précédente (←)" className="sm" onClick={() => engine.step(-1)}><ChevronLeft /></Btn><Btn tip="Ressource suivante (→)" className="sm" onClick={() => engine.step(1)}><ChevronRight /></Btn>
    <Btn tip={fav ? 'Retirer des favoris' : 'Ajouter aux favoris'} className="sm fav" on={fav} disabled={!r} onClick={() => engine.toggleFav(r!.key)}><Star /></Btn></span>;
}

/** Recherche rapide : ressources et commandes, au clavier. */
export function QuickDialog({ commands }: { commands: [string, () => unknown, string?][] }) {
  const [q, setQ] = useState(''), [at, setAt] = useState(0), ref = useRef<HTMLDivElement>(null);
  const items = useMemo(() => {
    const w = fold(q).split(/\s+/).filter(Boolean), favs = engine.rec?.favs ?? [], rec = engine.rec?.recents ?? [];
    const cmds = commands.filter(([l]) => w.length && w.every((k) => fold(l).includes(k))).slice(0, 5).map(([label, run, key]) => ({ key: label, label, sub: key ?? 'Commande', run, r: null as Resource | null }));
    const score = (r: Resource) => { const n = fold(r.name), f = w.join(' '); return (n === f ? 0 : n.startsWith(f) ? 1 : n.includes(f) ? 2 : 3) - (favs.includes(r.key) ? 1.5 : 0) - (rec.includes(r.key) ? 0.5 : 0) + n.length / 1000; };
    const pool = w.length ? engine.lib.filter((r) => w.every((k) => r.search.includes(k))).map((r) => [score(r), r] as const).sort((a, b) => a[0] - b[0]).slice(0, 40).map((e) => e[1]) : [...rec.slice(1), ...favs].filter((k, i, a) => a.indexOf(k) === i).map((k) => engine.byKey.get(k)).filter((r): r is Resource => !!r).slice(0, 20);
    return [...pool.slice(0, cmds.length && w.length ? 6 : 40).map((r) => ({ key: r.key, label: r.name, sub: subtitle(r), run: () => engine.openResource(r.key), r: r as Resource | null })), ...cmds, ...(cmds.length ? pool.slice(6).map((r) => ({ key: r.key, label: r.name, sub: subtitle(r), run: () => engine.openResource(r.key), r: r as Resource | null })) : [])];
  }, [q, commands]);
  const go = (i: number) => { const it = items[i]; if (!it) return; closeDialog(); void it.run(); }, cur = Math.min(at, items.length - 1);
  useEffect(() => { ref.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); }, [cur]);
  return <Dialog title="Recherche rapide"><div className="search"><Search /><input autoFocus type="search" role="combobox" aria-expanded aria-controls="quick-list" aria-activedescendant={items[cur] ? `quick-${cur}` : undefined} aria-label="Ressource ou commande" placeholder="Une ressource ou une commande" value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }} onKeyDown={(e) => { const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0; if (d && items.length) { e.preventDefault(); setAt((cur + d + items.length) % items.length); } else if (e.key === 'Enter') { e.preventDefault(); go(cur); } }} /></div>
    {!q && items.length > 0 && <p className="note">Récentes et favorites</p>}
    <div className="quick" id="quick-list" role="listbox" ref={ref}>{items.map((it, i) => <button key={it.key} id={`quick-${i}`} type="button" role="option" aria-selected={i === cur} className={i === cur ? 'on' : ''} onPointerMove={() => i !== cur && setAt(i)} onClick={() => go(i)}>{it.r ? <ResThumb r={it.r} size={32} /> : <i className="cmd" />}<span className="txt"><b>{it.label}</b><small>{it.sub}</small></span></button>)}{!items.length && <p className="empty">{q ? 'Rien ne correspond.' : 'Tapez un nom de bloc, d’objet ou de commande.'}</p>}</div>
  </Dialog>;
}

/** Pose un calque ou une couleur sur plusieurs ressources à la fois, en une étape annulable. */
export function ApplyDialog({ keys }: { keys: string[] }) {
  const primary = useApp((s) => s.primary), [clip] = useState<LayerClip | null>(copyLayer), [what, setWhat] = useState<'layer' | 'color'>(clip ? 'layer' : 'color'), [faces, setFaces] = useState<Faces>('all'), [blend, setBlend] = useState<BlendMode>('multiply'), [op, setOp] = useState(0.6), [to, setTo] = useState<Map<string, [number, number, number] | null>>(new Map());
  useEffect(() => { void targets(keys, faces).then((m) => { if (what === 'layer' && engine.tex) m.delete(engine.tex); setTo(m); }); }, [keys, faces, what]);
  const other = clip && what === 'layer' ? [...to.keys()].filter((p) => { const s = engine.size(p); return s && (s.w !== clip.w || s.h !== clip.h); }).length : 0;
  const run = async () => { closeDialog(); try { const n = what === 'layer' ? await applyLayer(clip!, to) : await applyColor(primary, blend, op, to); toast(`${n} texture${n > 1 ? 's' : ''} modifiée${n > 1 ? 's' : ''}. Vous pouvez annuler.`, 'ok'); setApp({ picked: null }); } catch (e) { fail(e); } };
  return <Dialog title={`Appliquer à ${keys.length} ressource${keys.length > 1 ? 's' : ''}`} footer={<><button type="button" className="btn" onClick={closeDialog}>Annuler</button><button type="button" className="btn pri" disabled={!to.size} onClick={() => void run()}>Appliquer à {to.size} texture{to.size > 1 ? 's' : ''}</button></>}>
    <Seg label="Contenu" value={what} onChange={setWhat} options={[['layer', clip ? `Calque « ${clip.name} »` : 'Calque actif'], ['color', 'Couleur']]} />
    {what === 'color' && <><div className="row"><i className="swatch" style={{ background: primary }} /><span>Couleur principale, en calque au-dessus de chaque texture.</span></div><Select label="Fusion" value={blend} options={BLEND_MODES} onChange={setBlend} /><Slider label="Opacité" value={op} onChange={setOp} /></>}
    {what === 'layer' && !clip && <p className="issue warn">Aucun calque actif à copier.</p>}
    <Select label="Où" value={faces} options={FACES} onChange={setFaces} />
    <div className="texgrid">{[...to.keys()].slice(0, 60).map((p) => <span key={p} className="texcell"><AsyncTex p={p} size={48} />{p.split('/').pop()!.replace('.png', '')}</span>)}</div>
    {to.size > 60 && <p className="note">et {to.size - 60} autres.</p>}
    {other > 0 && <p className="note">{other} texture{other > 1 ? 's' : ''} d’une autre taille : le calque y sera adapté sans flou.</p>}
    <p className="note">Un nouveau calque est ajouté : rien n’est effacé, et une seule annulation suffit à tout retirer.</p>
  </Dialog>;
}
