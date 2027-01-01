import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Box, ChevronsRight, Columns2, Download, FolderInput, Grid3x3, GripHorizontal, History, Keyboard, Layers, Library, Maximize, Pause, PictureInPicture2, Play, Redo2, Settings, SlidersHorizontal, Square, SquareSplitHorizontal, Undo2, Upload, Move3d, Paintbrush } from 'lucide-react';
import { RESOLUTIONS } from '../core/ops';
import { engine } from '../state/engine';
import { decodeImage, imageToLayer, pickFiles } from '../state/io';
import { openDialog, patchBrush, curBrush, setApp, toast, useApp, type PanelTab } from '../state/store';
import { tools } from '../state/tools';
import { Btn, Rename, Seg } from './bits';
import { openFiles } from './Home';
import { LayersPanel } from './Layers';
import { HistoryPanel, LibraryPanel, PropsPanel } from './Panels';
import { BrushPanel, ColorPanel, ContextBar, selectTool, ToolRail } from './Tools';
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
  setApp({ screen: 'home', dialog: null, brushOpen: false, colorOpen: false, compare: false, playing: false });
}
function TopBar() {
  const s = useApp(), h = engine.history, [ren, setRen] = useState(false);
  const save = { saved: 'Enregistré', dirty: 'Modifié', saving: 'Enregistrement…', error: 'Non enregistré' }[s.saving];
  return <header className="top">
    <Btn tip="Retour aux projets" onClick={() => void goHome()}><ArrowLeft /></Btn>
    <div className="title"><Rename value={engine.rec!.name} editing={ren} setEditing={setRen} onDone={(name) => { engine.rec!.name = name; engine.touchRec(); setApp({}); }} /><small data-testid="save-state" className={s.saving} role="status">{save} · {engine.rec!.version || 'sans version'}</small></div>
    <Btn tip="Annuler (Ctrl+Z)" disabled={!h.pos && !engine.float} onClick={() => engine.undo()}><Undo2 /></Btn><Btn tip="Rétablir (Ctrl+Maj+Z)" disabled={h.pos >= h.entries.length} onClick={() => engine.redo()}><Redo2 /></Btn>
    <span className="grow" />
    <Seg label="Espace de travail" value={s.view} onChange={(view) => setApp({ view })} options={[['2d', <><Square key="2" /><span className="lbl">2D</span></>, 'Studio 2D'], ['split', <Columns2 key="s" />, '2D et 3D côte à côte'], ['3d', <><Box key="3" /><span className="lbl">3D</span></>, 'Studio 3D']]} />
    <span className="grow" />
    <span className="imports"><Btn tip="Importer un pack, des images ou un projet" onClick={async () => openFiles(await pickFiles({ accept: '.zip,.png,.nxts,.jar,image/png' }))}><Upload /></Btn><Btn tip="Importer un dossier" className="wide-only" onClick={async () => openFiles(await pickFiles({ folder: true }))}><FolderInput /></Btn></span>
    <button type="button" className="btn pri export" data-testid="export" onClick={() => { engine.commitFloat(); openDialog('export'); }}><Download /> <span className="lbl">Exporter</span></button>
    <Btn tip="Raccourcis et gestes" className="wide-only" onClick={() => openDialog('help')}><Keyboard /></Btn><Btn tip="Paramètres" onClick={() => openDialog('settings')}><Settings /></Btn>
  </header>;
}
const TABS: [PanelTab, string, typeof Layers][] = [['layers', 'Calques', Layers], ['library', 'Bibliothèque', Library], ['props', 'Propriétés', SlidersHorizontal], ['history', 'Historique', History]];
function SidePanel() {
  const s = useApp(), f = s.panelFloat, start = useRef<{ x: number; y: number; w: number; px: number; py: number } | null>(null);
  const grab = (resize: boolean) => ({
    onPointerDown: (e: React.PointerEvent) => { e.currentTarget.setPointerCapture(e.pointerId); start.current = { x: e.clientX, y: e.clientY, w: s.panelWidth, px: f?.x ?? 0, py: f?.y ?? 0 }; },
    onPointerMove: (e: React.PointerEvent) => {
      const o = start.current;
      if (!o) return;
      const dx = e.clientX - o.x, dy = e.clientY - o.y;
      if (resize) setApp({ panelWidth: Math.min(560, Math.max(250, o.w + (s.leftHanded || f ? dx : -dx))) });
      else if (f) setApp({ panelFloat: { x: Math.min(innerWidth - 80, Math.max(0, o.px + dx)), y: Math.min(innerHeight - 60, Math.max(0, o.py + dy)) } });
    },
    onPointerUp: () => { start.current = null; },
  });
  return <aside className={`side ${f ? 'float' : ''}`} style={{ '--pw': `${s.panelWidth}px`, ...(f ? { left: f.x, top: f.y } : {}) } as React.CSSProperties} aria-label="Panneaux">
    <div className="resize" role="separator" aria-orientation="vertical" aria-label="Largeur du panneau" {...grab(true)} />
    <div className="tabs" role="tablist">{f && <span className="drag" title="Déplacer le panneau" {...grab(false)}><GripHorizontal /></span>}{TABS.map(([k, l, I]) => <button key={k} type="button" role="tab" aria-selected={s.tab === k} className={s.tab === k ? 'on' : ''} title={l} onClick={() => setApp({ tab: k })}><I /><span>{l}</span></button>)}<Btn tip="Masquer le panneau" className="sm" onClick={() => setApp({ panelOpen: false })}><ChevronsRight /></Btn></div>
    {s.tab === 'layers' ? <LayersPanel /> : s.tab === 'library' ? <LibraryPanel /> : s.tab === 'props' ? <PropsPanel /> : <HistoryPanel />}
  </aside>;
}
function BottomBar() {
  const s = useApp(), p = engine.tex, size = p && engine.size(p), f = p && engine.frameInfo(p), [, z] = useState(0);
  useEffect(() => { const u = () => z((n) => n + 1); addEventListener('nxts-zoom', u); return () => removeEventListener('nxts-zoom', u); }, []);
  const face = s.activeFace != null ? engine.model.quads[s.activeFace] : null;
  const V: [Preset, string][] = [['iso', 'Isométrique'], ['up', 'Dessus'], ['down', 'Dessous'], ['north', 'Nord'], ['south', 'Sud'], ['east', 'Est'], ['west', 'Ouest'], ['reset', 'Réinitialiser']];
  return <footer className="bottom">
    <button type="button" className="chip num" title="Changer la résolution" onClick={() => openDialog('resize')} data-testid="resolution">{f ? `${f.fw} × ${f.fh}` : size ? `${size.w} × ${size.h}` : '—'}{f && f.fw !== f.fh ? '' : f && !RESOLUTIONS.includes(f.fw) ? ' perso.' : ''}</button>
    <span className="what" title={p ?? ''}>{engine.res?.name}{face && ` · ${face.part && engine.model.kind !== 'block' ? face.part : { up: 'Dessus', down: 'Dessous', north: 'Nord', south: 'Sud', east: 'Est', west: 'Ouest' }[face.dir ?? 'up']}`}<small>{p?.split('/').pop()}</small></span>
    {f && f.count > 1 && <><Btn tip={s.playing ? 'Pause' : 'Lire l’animation'} className="sm" on={s.playing} onClick={() => { engine.tick = 0; setApp({ playing: !s.playing }); }}>{s.playing ? <Pause /> : <Play />}</Btn><span className="num mini">{f.index + 1}/{f.count}</span></>}
    <span className="grow" />
    <button type="button" className={`chip cmp-btn ${s.compare ? 'on' : ''}`} aria-pressed={s.compare} title="Basculer entre la texture d’origine et la vôtre (C)" data-testid="compare" onClick={() => void engine.setCompare(!s.compare)}><SquareSplitHorizontal /> {s.compare ? 'Original' : 'Comparer'}</button>
    {s.view !== '2d' && <><Seg label="Mode 3D" value={s.mode3d} onChange={(mode3d) => setApp({ mode3d })} options={[['paint', <Paintbrush key="p" />, 'Peindre sur le modèle'], ['orbit', <Move3d key="o" />, 'Tourner le modèle']]} />
      <select className="views" aria-label="Vue de la caméra" value="" onChange={(e) => { const v = e.target.value; if (v === 'persp') setApp({ ortho: !s.ortho }); else if (v.startsWith('t')) { const [dx, dy] = { tl: [-45, 0], tr: [45, 0], tu: [0, 15], td: [0, -15] }[v]!; view3d.turn(dx, dy); } else view3d.go(v as Preset); }}><option value="" disabled>Vue…</option><optgroup label="Caméra">{V.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</optgroup><optgroup label="Tourner par pas"><option value="tl">45° à gauche</option><option value="tr">45° à droite</option><option value="tu">15° vers le haut</option><option value="td">15° vers le bas</option></optgroup><option value="persp">{s.ortho ? 'Passer en perspective' : 'Passer en orthographique'}</option></select></>}
    {s.view !== '3d' && <><Btn tip="Grille de pixels" className="sm" on={s.grid} onClick={() => setApp({ grid: !s.grid })}><Grid3x3 /></Btn><span className="num mini zoomv">{Math.round(view2d.scale * 100)} %</span></>}
    {s.view !== 'split' && <Btn tip="Vignette de l’autre vue" className="sm" on={s.pip} onClick={() => setApp({ pip: !s.pip })}><PictureInPicture2 /></Btn>}
    <Btn tip="Recentrer (F)" className="sm" onClick={() => { view2d.fit(); view3d.go('reset'); }}><Maximize /></Btn>
  </footer>;
}
function useShortcuts() {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement, s = useApp.getState();
      if (s.dialog || t.closest('input:not([type=range]):not([type=checkbox]),textarea,select')) return;
      const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
      const run = (f: () => void) => { e.preventDefault(); f(); };
      if (mod) {
        if (k === 'z') run(() => (e.shiftKey ? engine.redo() : engine.undo())); else if (k === 'y') run(() => engine.redo());
        else if (k === 's') run(() => void engine.flush().then(() => toast('Projet enregistré sur cet appareil.', 'ok'))); else if (k === 'e') run(() => openDialog('export'));
        else if (k === 'a') run(() => tools.selectAll()); else if (k === 'd') run(() => engine.setSel(null)); else if (k === 'i' && e.shiftKey) run(() => tools.invert());
        else if (k === 'c') run(() => tools.copy(e.shiftKey)); else if (k === 'x') run(() => tools.cut());
        return;
      }
      if (e.altKey) { const v = ({ Digit1: '2d', Digit2: '3d', Digit3: 'split' } as const)[e.code as 'Digit1']; if (v) run(() => setApp({ view: v })); return; }
      const tool = ({ b: 'brush', e: 'eraser', m: 'select', i: 'picker', g: 'fill', d: 'gradient', v: 'move', t: 'transform', h: 'hand', z: 'zoom' } as const)[k as 'b'];
      if (tool) run(() => { if (tool !== s.tool) selectTool(tool); if (k === 'm') setApp({ selShape: 'rect' }); });
      else if (k === 'l' || k === 'w') run(() => { selectTool('select'); setApp({ selShape: k === 'l' ? 'lasso' : 'wand' }); });
      else if (k === 'x') run(() => setApp({ primary: s.secondary, secondary: s.primary }));
      else if (k === '[' || k === ']') run(() => { const b = curBrush(), st = b.size < 10 ? 1 : b.size < 40 ? 4 : 10; patchBrush({ size: Math.min(128, Math.max(1, b.size + (k === ']' ? st : -st))) }); });
      else if (/^[0-9]$/.test(k)) run(() => patchBrush({ opacity: k === '0' ? 1 : +k / 10 }));
      else if (k === 'c' && !e.repeat && !s.compare) run(() => void engine.setCompare(true));
      else if (k === 'f') run(() => { view2d.fit(); view3d.go('reset'); });
      else if (k === 'tab' && (t === document.body || t.closest('.stage'))) run(() => setApp({ panelOpen: !s.panelOpen }));
      else if (k === 'delete' || k === 'backspace') run(() => tools.clear());
      else if (k === 'enter' && engine.float) run(() => engine.commitFloat());
      else if (k === 'escape') run(() => { if (engine.float) engine.cancelFloat(); else if (s.brushOpen || s.colorOpen) setApp({ brushOpen: false, colorOpen: false }); else engine.setSel(null); });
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
export function Editor() {
  const s = useApp(), pip = s.pip && s.view !== 'split';
  useShortcuts();
  useEffect(() => { if (innerWidth <= 1000 && innerHeight > innerWidth) setApp({ panelOpen: false }); }, []);
  useEffect(() => { if (s.saving !== 'saved') return; const t = setTimeout(() => void saveThumb(), 1500); return () => clearTimeout(t); }, [s.saving, s.rev.model]);
  const cls = (v: '2d' | '3d') => (s.view === 'split' ? 'pane' : s.view === v ? 'pane' : pip ? 'pip' : 'hidden');
  return <div className={`editor view-${s.view} ${s.leftHanded ? 'lefty' : ''} ${s.panelOpen ? '' : 'noside'} ${s.panelFloat ? 'floating' : ''}`}>
    <TopBar /><ToolRail />
    <section className="stage" aria-label="Zone de dessin"><ContextBar />
      <div className="views-wrap"><div className={cls('2d')} data-pane="2d"><View2D main={s.view !== '3d'} /></div><div className={cls('3d')} data-pane="3d"><View3D main={s.view !== '2d'} /></div>
        {s.compare && <div className="badge">Texture d’origine</div>}{s.brushOpen && <BrushPanel />}{s.colorOpen && <ColorPanel />}</div>
      <BottomBar /></section>
    {s.panelOpen ? <SidePanel /> : <div className="reopen">{TABS.map(([k, l, I]) => <Btn key={k} tip={l} onClick={() => setApp({ tab: k, panelOpen: true })}><I /></Btn>)}</div>}
  </div>;
}
