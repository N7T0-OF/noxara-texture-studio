import { useEffect, useRef, useState } from 'react';
import { Box, Columns2, Download, FolderInput, Grid3x3, History, Keyboard, Layers, Library, Maximize, Pause, PictureInPicture2, Play, Settings, SlidersHorizontal, SquareSplitHorizontal, Scaling, Trash2, Upload, WandSparkles, Wrench } from 'lucide-react';
import { RESOLUTIONS } from '../core/ops';
import { engine } from '../state/engine';
import { decodeImage, imageToLayer, pickFiles } from '../state/io';
import { openDialog, patchBrush, curBrush, setApp, toast, useApp, type PanelTab } from '../state/store';
import { modeler } from '../state/modeler';
import { tools } from '../state/tools';
import { Btn, Floating, Rename, Seg } from './bits';
import { openFiles } from './Home';
import { LayersPanel } from './Layers';
import { ModelPanel } from './Model';
import { HistoryPanel, LibraryPanel, PropsPanel } from './Panels';
import { AdjustPanel, BrushPanel, ColorPanel, ContextBar, Rail, selectTool, ToolBtn } from './Tools';
import { view2d, View2D } from './View2D';
import { view3d, View3D, type Preset } from './View3D';
import { drawThumb } from './thumbs';

/** Vignette du projet, refaite seulement quand l'image a changé. */
async function saveThumb() {
  const rec = engine.rec, res = engine.res;
  if (!rec || !res) return;
  const c = document.createElement('canvas');
  c.width = c.height = 192;
  await drawThumb(c, res);
  const t = c.toDataURL('image/png');
  if (engine.rec === rec && rec.thumb !== t) { rec.thumb = t; engine.touchRec(); }
}
export async function goHome() {
  await saveThumb();
  await engine.close();
  setApp({ screen: 'home', dialog: null, brushOpen: false, menu: null, compare: false, playing: false });
}
/** Ouvre un onglet du panneau de droite, ou le ferme s'il est déjà affiché. */
const showTab = (tab: PanelTab, toggle = false) => { const s = useApp.getState(); setApp(toggle && s.panelOpen && s.tab === tab && !s.brushOpen ? { panelOpen: false } : { tab, panelOpen: true, brushOpen: false, menu: innerWidth <= 760 ? null : s.menu }); };
/** Ouvre le panneau Modèle et, s'il n'y a pas d'ambiguïté, le modèle affiché. */
const showModel = () => { const s = useApp.getState(), shut = s.panelOpen && s.tab === 'model' && !s.brushOpen; showTab('model', true); if (shut || engine.me) return; const [id] = modeler.refs(); if (id && !modeler.isFlat(id)) modeler.open(id); };
const LeftTools = () => <><ToolBtn t="select" /><ToolBtn t="transform" also="move" /></>;
const PaintTools = () => <><ToolBtn t="brush" /><ToolBtn t="smudge" /><ToolBtn t="eraser" /><ToolBtn t="fill" also="gradient" /></>;
function TopBar() {
  const s = useApp(), menu = (m: 'actions' | 'adjust') => setApp({ menu: s.menu === m ? null : m, ...(innerWidth <= 760 && { brushOpen: false }) });
  return <header className="top glass">
    <div className="side-l"><button type="button" className="gallery" onClick={() => void goHome()}>Galerie</button>
      <Btn tip="Actions" aria-expanded={s.menu === 'actions'} className={s.menu === 'actions' ? 'open' : ''} onClick={() => menu('actions')}><Wrench /></Btn><Btn tip="Ajustements" aria-expanded={s.menu === 'adjust'} className={s.menu === 'adjust' ? 'open' : ''} onClick={() => menu('adjust')}><WandSparkles /></Btn><span className="bar-tools"><LeftTools /></span></div>
    <Seg label="Espace de travail" value={s.view} onChange={(view) => setApp({ view })} options={[['2d', '2D', 'Studio 2D'], ['split', <Columns2 key="s" />, '2D et 3D côte à côte'], ['3d', '3D', 'Studio 3D']]} />
    <div className="side-r"><span className="bar-tools"><PaintTools /></span>
      <Btn tip="Bibliothèque" className={s.panelOpen && s.tab === 'library' ? 'open' : ''} onClick={() => showTab('library', true)}><Library /></Btn><Btn tip="Modèle" className={s.panelOpen && s.tab === 'model' ? 'open' : ''} onClick={showModel}><Box /></Btn><Btn tip="Calques" className={s.panelOpen && s.tab === 'layers' ? 'open' : ''} onClick={() => showTab('layers', true)}><Layers /></Btn>
      <button type="button" className="disc" style={{ background: s.primary }} aria-label={`Couleur principale ${s.primary}`} title="Couleurs" aria-expanded={s.colorOpen} onClick={() => setApp({ colorOpen: !s.colorOpen })} /></div>
  </header>;
}
function ActionsPanel() {
  const s = useApp(), [ren, setRen] = useState(false), close = () => setApp({ menu: null }), go = (f: () => unknown) => () => { close(); void f(); };
  return <Floating id="actions" title="Actions" className="menupop" onClose={close}>
    <div className="proj"><Rename value={engine.rec!.name} editing={ren} setEditing={setRen} onDone={(name) => { engine.rec!.name = name; engine.touchRec(); setApp({}); }} />{!ren && <button type="button" className="link" onClick={() => setRen(true)}>Renommer</button>}</div>
    <button type="button" className="act sky" data-testid="export" onClick={go(() => { engine.commitFloat(); openDialog('export'); })}><Download /> Exporter le pack</button>
    <button type="button" className="act" onClick={go(async () => openFiles(await pickFiles({ accept: '.zip,.png,.nxts,.jar,image/png' })))}><Upload /> Importer un pack, des images ou un projet</button>
    <button type="button" className="act" onClick={go(async () => openFiles(await pickFiles({ folder: true })))}><FolderInput /> Importer un dossier</button>
    <button type="button" className="act" onClick={go(() => openDialog('resize'))}><Scaling /> Changer la résolution</button>
    <button type="button" className="act" aria-pressed={s.grid} onClick={() => setApp({ grid: !s.grid })}><Grid3x3 /> {s.grid ? 'Masquer' : 'Afficher'} la grille de pixels</button>
    <button type="button" className="act" onClick={go(() => showTab('props'))}><SlidersHorizontal /> Propriétés et animation</button>
    <button type="button" className="act" onClick={go(() => showTab('history'))}><History /> Historique</button>
    <button type="button" className="act" onClick={go(() => openDialog('help'))}><Keyboard /> Raccourcis et gestes</button>
    <button type="button" className="act" onClick={go(() => openDialog('settings'))}><Settings /> Paramètres</button>
    <button type="button" className="act bad" onClick={go(() => tools.clear('Calque vidé'))}><Trash2 /> Effacer le calque actif</button>
  </Floating>;
}
const TABS: [PanelTab, string, typeof Layers][] = [['layers', 'Calques', Layers], ['library', 'Bibliothèque', Library], ['model', 'Modèle', Box], ['props', 'Propriétés', SlidersHorizontal], ['history', 'Historique', History]];
function SidePanel() {
  const s = useApp(), start = useRef<{ x: number; w: number } | null>(null), dir = s.leftHanded || s.pos.side ? 1 : -1;
  return <Floating id="side" role="complementary" title={TABS.find((t) => t[0] === s.tab)![1]} className="side" style={{ '--pw': `${s.panelWidth}px` } as React.CSSProperties} onClose={() => setApp({ panelOpen: false })}
    edge={<div className="resize" role="separator" aria-orientation="vertical" aria-label="Largeur du panneau" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); start.current = { x: e.clientX, w: s.panelWidth }; }} onPointerMove={(e) => { const o = start.current; if (o) setApp({ panelWidth: Math.min(560, Math.max(260, o.w + (e.clientX - o.x) * dir)) }); }} onPointerUp={() => { start.current = null; }} />}>
    <div className="tabs" role="tablist">{TABS.map(([k, l, I]) => <button key={k} type="button" role="tab" aria-selected={s.tab === k} className={s.tab === k ? 'on' : ''} title={l} aria-label={l} onClick={() => setApp({ tab: k })}><I /></button>)}</div>
    {s.tab === 'layers' ? <LayersPanel /> : s.tab === 'library' ? <LibraryPanel /> : s.tab === 'model' ? <ModelPanel /> : s.tab === 'props' ? <PropsPanel /> : <HistoryPanel />}
  </Floating>;
}
function BottomBar() {
  const s = useApp(), p = engine.tex, size = p && engine.size(p), f = p && engine.frameInfo(p), [, z] = useState(0);
  useEffect(() => { const u = () => z((n) => n + 1); addEventListener('nxts-zoom', u); return () => removeEventListener('nxts-zoom', u); }, []);
  const face = s.activeFace != null ? engine.model.quads[s.activeFace] : null;
  const V: [Preset, string][] = [['iso', 'Isométrique'], ['up', 'Dessus'], ['down', 'Dessous'], ['north', 'Nord'], ['south', 'Sud'], ['east', 'Est'], ['west', 'Ouest'], ['reset', 'Réinitialiser']];
  const save = { saved: 'Enregistré', dirty: 'Modifié', saving: 'Enregistrement…', error: 'Non enregistré' }[s.saving];
  return <footer className="bottom"><div className="glass pill">
    <button type="button" className="chip num" title="Changer la résolution" onClick={() => openDialog('resize')} data-testid="resolution">{f ? `${f.fw} × ${f.fh}` : size ? `${size.w} × ${size.h}` : '—'}{f && f.fw !== f.fh ? '' : f && !RESOLUTIONS.includes(f.fw) ? ' perso.' : ''}</button>
    <span className="what" title={p ?? ''}>{engine.res?.name}{face && ` · ${face.part && engine.model.kind !== 'block' ? face.part : { up: 'Dessus', down: 'Dessous', north: 'Nord', south: 'Sud', east: 'Est', west: 'Ouest' }[face.dir ?? 'up']}`}<small className="file">{p?.split('/').pop()}</small></span>
    {f && f.count > 1 && <><Btn tip={s.playing ? 'Pause' : 'Lire l’animation'} className="sm" on={s.playing} onClick={() => { engine.tick = 0; setApp({ playing: !s.playing }); }}>{s.playing ? <Pause /> : <Play />}</Btn><span className="num mini">{f.index + 1}/{f.count}</span></>}
    <small data-testid="save-state" className={`save ${s.saving}`} role="status">{save} · {engine.rec!.version || 'sans version'}</small></div>
    <div className="glass pill">
    <button type="button" className={`chip cmp-btn ${s.compare ? 'on' : ''}`} aria-pressed={s.compare} title="Basculer entre la texture d’origine et la vôtre (C)" data-testid="compare" onClick={() => void engine.setCompare(!s.compare)}><SquareSplitHorizontal /> {s.compare ? 'Original' : 'Comparer'}</button>
    {s.view !== '2d' && <><Seg label="Mode 3D" value={s.mode3d} onChange={(mode3d) => setApp({ mode3d })} options={[['orbit', 'Orbiter', 'Orbiter : tourner le modèle'], ['paint', 'Peindre 3D', 'Peindre sur le modèle'], ...(engine.me ? [['model', 'Modeler', 'Choisir et déplacer les éléments'] as ['model', string, string]] : [])]} />
      <select className="views" aria-label="Vue de la caméra" value="" onChange={(e) => { const v = e.target.value; if (v === 'persp') setApp({ ortho: !s.ortho }); else if (v.startsWith('t')) { const [dx, dy] = { tl: [-45, 0], tr: [45, 0], tu: [0, 15], td: [0, -15] }[v]!; view3d.turn(dx, dy); } else view3d.go(v as Preset); }}><option value="" disabled>Vue…</option><optgroup label="Caméra">{V.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</optgroup><optgroup label="Tourner par pas"><option value="tl">45° à gauche</option><option value="tr">45° à droite</option><option value="tu">15° vers le haut</option><option value="td">15° vers le bas</option></optgroup><option value="persp">{s.ortho ? 'Passer en perspective' : 'Passer en orthographique'}</option></select></>}
    {s.view !== '3d' && <><ToolBtn t="hand" /><ToolBtn t="zoom" /><Btn tip="Grille de pixels" className="sm" on={s.grid} onClick={() => setApp({ grid: !s.grid })}><Grid3x3 /></Btn><span className="num mini zoomv">{Math.round(view2d.scale * 100)} %</span></>}
    {s.view !== 'split' && <Btn tip="Vignette de l’autre vue" className="sm" on={s.pip} onClick={() => setApp({ pip: !s.pip })}><PictureInPicture2 /></Btn>}
    <Btn tip="Recentrer (F)" className="sm" onClick={() => { view2d.fit(); view3d.go('reset'); }}><Maximize /></Btn></div>
  </footer>;
}
function useShortcuts() {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement, s = useApp.getState();
      if (s.dialog || t.closest('input:not([type=range]):not([type=checkbox]),textarea,select')) return;
      const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
      const run = (f: () => void) => { e.preventDefault(); f(); };
      if (engine.me && s.mode3d === 'model' && !e.altKey) {
        const step = e.shiftKey ? 4 * s.snap : s.snap, n = ({ arrowleft: [0, -1], arrowright: [0, 1], arrowup: [2, -1], arrowdown: [2, 1], pageup: [1, 1], pagedown: [1, -1] } as Record<string, [0 | 1 | 2, number]>)[k];
        if (n && !t.closest('[role=slider],input,.vlist')) { run(() => modeler.nudge(n[0], n[1] * step)); return; }
        if (mod && k === 'd') { run(() => modeler.duplicate()); return; }
        if (mod && k === 'a') { run(() => { engine.me!.sel = engine.me!.json.elements!.map((_, i) => i); modeler.select(null, true); }); return; }
        if (k === 'delete' || k === 'backspace') { run(() => modeler.remove()); return; }
        if (k === 'escape') { run(() => (engine.me!.sel.length ? modeler.select(null) : modeler.close())); return; }
      }
      if (mod) {
        if (k === 'z') run(() => (e.shiftKey ? engine.redo() : engine.undo())); else if (k === 'y') run(() => engine.redo());
        else if (k === 's') run(() => void engine.flush().then(() => toast('Projet enregistré sur cet appareil.', 'ok'))); else if (k === 'e') run(() => openDialog('export'));
        else if (k === 'a') run(() => tools.selectAll()); else if (k === 'd') run(() => engine.setSel(null)); else if (k === 'i' && e.shiftKey) run(() => tools.invert());
        else if (k === 'c') run(() => tools.copy(e.shiftKey)); else if (k === 'x') run(() => tools.cut());
        return;
      }
      if (e.altKey) { const v = ({ Digit1: '2d', Digit2: '3d', Digit3: 'split' } as const)[e.code as 'Digit1']; if (v) run(() => setApp({ view: v })); return; }
      const tool = ({ b: 'brush', s: 'smudge', e: 'eraser', m: 'select', i: 'picker', g: 'fill', d: 'gradient', v: 'move', t: 'transform', h: 'hand', z: 'zoom' } as const)[k as 'b'];
      if (tool) run(() => { if (tool !== s.tool) selectTool(tool); if (k === 'm') setApp({ selShape: 'rect' }); });
      else if (k === 'l' || k === 'w') run(() => { selectTool('select'); setApp({ selShape: k === 'l' ? 'lasso' : 'wand' }); });
      else if (k === 'x') run(() => setApp({ primary: s.secondary, secondary: s.primary }));
      else if (k === '[' || k === ']') run(() => { const b = curBrush(), st = b.size < 10 ? 1 : b.size < 40 ? 4 : 10; patchBrush({ size: Math.min(128, Math.max(1, b.size + (k === ']' ? st : -st))) }); });
      else if (/^[0-9]$/.test(k)) run(() => patchBrush({ opacity: k === '0' ? 1 : +k / 10 }));
      else if (k === 'c' && !e.repeat && !s.compare) run(() => void engine.setCompare(true));
      else if (k === 'f') run(() => { view2d.fit(); view3d.go('reset'); });
      else if (k === 'tab' && (t === document.body || t.closest('.stage'))) run(() => setApp({ panelOpen: !s.panelOpen }));
      else if (k === 'delete' || k === 'backspace') run(() => tools.clear());
      else if (k === 'enter' && (engine.float || engine.adj)) run(() => engine.commitFloat());
      else if (k === 'escape') run(() => { if (engine.float) engine.cancelFloat(); else if (engine.adj) engine.setAdjust(null); else if (s.menu || s.brushOpen) setApp({ menu: null, brushOpen: false }); else engine.setSel(null); });
    };
    const up = (e: KeyboardEvent) => { if (e.key.toLowerCase() === 'c' && useApp.getState().compare && !(e.target as HTMLElement).closest('.cmp-btn')) void engine.setCompare(false); };
    const paste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement).closest?.('input,textarea') || useApp.getState().dialog) return;
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/'));
      e.preventDefault();
      if (f && engine.tex) void decodeImage(f).then((b) => imageToLayer(engine.tex!, b, 'Image collée'), (x) => toast(x.message, 'error')); else void tools.paste();
    };
    addEventListener('keydown', down); addEventListener('keyup', up); addEventListener('paste', paste);
    return () => { removeEventListener('keydown', down); removeEventListener('keyup', up); removeEventListener('paste', paste); };
  }, []);
}
/** Horloge des animations, à 20 ticks par seconde. Elle ne dépend pas de la vue 3D, absente sans WebGL. */
function useTicks(playing: boolean) {
  useEffect(() => {
    if (!playing) return;
    let raf = 0, last = performance.now(), acc = 0;
    const loop = (now: number) => { raf = requestAnimationFrame(loop); acc += Math.min(100, Math.max(0, now - last)) / 50; last = now; if (acc >= 1) { engine.tick += Math.floor(acc); acc %= 1; } };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
}
export function Editor() {
  const s = useApp(), pip = s.pip && s.view !== 'split';
  useShortcuts();
  useTicks(s.playing);
  useEffect(() => { if (innerWidth <= 1000 && innerHeight > innerWidth) setApp({ panelOpen: false }); if (innerWidth <= 760) setApp({ colorOpen: false }); }, []);
  useEffect(() => { if (s.saving !== 'saved') return; const t = setTimeout(() => void saveThumb(), 1500); return () => clearTimeout(t); }, [s.saving, s.rev.model]);
  const cls = (v: '2d' | '3d') => (s.view === 'split' ? 'pane' : s.view === v ? 'pane' : pip ? 'pip glass' : 'hidden');
  // Les vues se décalent des panneaux restés à leur place ; un panneau déplacé flotte librement au-dessus.
  const dock = `${s.leftHanded ? 'lefty' : ''} ${s.panelOpen && !s.pos.side ? 'dock-r' : ''} ${s.colorOpen && !s.pos.colors ? 'dock-l' : ''}`;
  return <div className={`editor view-${s.view} ${dock}`} style={{ '--pw': `${s.panelWidth}px` } as React.CSSProperties}>
    <section className="stage" aria-label="Zone de dessin">
      <div className="views-wrap"><div className={cls('2d')} data-pane="2d"><View2D main={s.view !== '3d'} /></div><div className={cls('3d')} data-pane="3d"><View3D main={s.view !== '2d'} /></div>
        {s.compare && <div className="badge">Texture d’origine</div>}</div>
      <div className="ctx-wrap"><ContextBar /></div><BottomBar /></section>
    <TopBar /><Rail /><nav className="dock glass" aria-label="Outils"><LeftTools /><PaintTools /></nav>
    {s.colorOpen && <ColorPanel />}{s.panelOpen && <SidePanel />}{s.brushOpen && <BrushPanel />}{s.menu === 'actions' && <ActionsPanel />}{s.menu === 'adjust' && <AdjustPanel />}
  </div>;
}
