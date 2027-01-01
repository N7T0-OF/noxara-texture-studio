import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Blend, BoxSelect, Brush as BrushI, Check, Download, Eraser, FlipHorizontal2, FlipVertical2, Hand, Lasso, Move, PaintBucket, Pipette, Plus, RotateCcw, RotateCw, Trash2, Upload, WandSparkles, X, ZoomIn, Scaling, SquareSplitHorizontal, SquareSplitVertical } from 'lucide-react';
import { coverage, parseBrushes, type Brush } from '../core/brush';
import { resizeBuf } from '../core/ops';
import { hexToRgb, hsvToRgb, rgbToHex, rgbToHsv } from '../core/pixels';
import { engine } from '../state/engine';
import { decodeImage, download, pickFiles } from '../state/io';
import { curBrush, patchBrush, setApp, toast, useApp, type Tool } from '../state/store';
import { tools } from '../state/tools';
import { utf8 } from '../core/zip';
import { Btn, Select, Seg, Slider, Toggle } from './bits';

export const TOOLS: [Tool, string, typeof BrushI, string][] = [
  ['brush', 'Pinceau', BrushI, 'B'], ['eraser', 'Gomme', Eraser, 'E'], ['select', 'Sélection', BoxSelect, 'M'], ['picker', 'Pipette', Pipette, 'I'], ['fill', 'Pot de peinture', PaintBucket, 'G'],
  ['gradient', 'Dégradé', Blend, 'D'], ['move', 'Déplacement', Move, 'V'], ['transform', 'Transformation', Scaling, 'T'], ['hand', 'Main (déplacer la vue)', Hand, 'H'], ['zoom', 'Zoom', ZoomIn, 'Z'],
];
export function selectTool(t: Tool) {
  const s = useApp.getState();
  if (t === s.tool && (t === 'brush' || t === 'eraser')) { setApp({ brushOpen: !s.brushOpen, colorOpen: false }); return; }
  if (s.tool === 'transform') engine.commitFloat();
  setApp({ tool: t, brushOpen: s.brushOpen && (t === 'brush' || t === 'eraser') });
  if (t === 'transform') { if (s.view === '3d') setApp({ view: 'split' }); tools.beginTransform(); }
}
export function ToolRail() {
  const s = useApp(), b = curBrush(s);
  return <nav className="rail" aria-label="Outils">
    <div className="tools">{TOOLS.map(([t, l, I, k]) => <Btn key={t} tip={`${l} (${k})`} on={s.tool === t} onClick={() => selectTool(t)}><I /></Btn>)}</div>
    <div className="sliders">
      <VSlider label="Taille" value={Math.sqrt((b.size - 1) / 127)} text={`${b.size}`} onChange={(v) => patchBrush({ size: Math.max(1, Math.round(1 + v * v * 127)) })} />
      <VSlider label="Opacité" value={b.opacity} text={`${Math.round(b.opacity * 100)}`} onChange={(v) => patchBrush({ opacity: Math.max(0.01, Math.round(v * 100) / 100) })} />
    </div>
    <div className="swatches">
      <button type="button" className="sw main" style={{ background: s.primary }} aria-label={`Couleur principale ${s.primary}`} title="Couleur principale" aria-expanded={s.colorOpen} onClick={() => setApp({ colorOpen: !s.colorOpen, brushOpen: false })} />
      <button type="button" className="sw alt" style={{ background: s.secondary }} aria-label="Échanger avec la couleur secondaire (X)" title="Échanger les couleurs (X)" onClick={() => setApp({ primary: s.secondary, secondary: s.primary })}><ArrowLeftRight /></button>
    </div>
  </nav>;
}
function VSlider({ label, value, text, onChange }: { label: string; value: number; text: string; onChange: (v: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const set = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); onChange(Math.min(1, Math.max(0, r.width > r.height ? (e.clientX - r.left) / r.width : 1 - (e.clientY - r.top) / r.height))); };
  return <div className="vs"><div ref={ref} role="slider" tabIndex={0} aria-label={label} aria-valuenow={Math.round(value * 100)} aria-valuetext={text} aria-valuemin={0} aria-valuemax={100} className="vtrack" style={{ '--p': value } as React.CSSProperties}
    onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); set(e); }} onPointerMove={(e) => { if (e.buttons) set(e); }} onKeyDown={(e) => { const d = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05 }[e.key]; if (d) { e.preventDefault(); onChange(Math.min(1, Math.max(0, value + d))); } }}><i /></div><span title={label}>{text}</span></div>;
}

/** Options de l'outil courant, au-dessus du canevas. */
export function ContextBar() {
  const s = useApp(), rev = s.rev.sel, sel = engine.sel, fl = engine.float;
  void rev;
  const sym = <><Btn tip={s.view === '3d' ? 'Symétrie gauche-droite du modèle' : 'Symétrie verticale'} className="sm" on={s.symX} onClick={() => setApp({ symX: !s.symX })}><SquareSplitHorizontal /></Btn><Btn tip={s.view === '3d' ? 'Symétrie avant-arrière du modèle' : 'Symétrie horizontale'} className="sm" on={s.symY} onClick={() => setApp({ symY: !s.symY })}><SquareSplitVertical /></Btn></>;
  const tol = <label className="mini">Tolérance<input type="range" min={0} max={0.6} step={0.01} value={s.tolerance} onChange={(e) => setApp({ tolerance: +e.target.value })} /></label>;
  const flips = <><Btn tip="Miroir horizontal" className="sm" onClick={() => tools.flip('h')}><FlipHorizontal2 /></Btn><Btn tip="Miroir vertical" className="sm" onClick={() => tools.flip('v')}><FlipVertical2 /></Btn><Btn tip="Tourner à gauche" className="sm" onClick={() => tools.rotate90(-1)}><RotateCcw /></Btn><Btn tip="Tourner à droite" className="sm" onClick={() => tools.rotate90(1)}><RotateCw /></Btn></>;
  return <div className="ctx" role="toolbar" aria-label="Options de l’outil">
    {(s.tool === 'brush' || s.tool === 'eraser') && <><button type="button" className="chip" aria-expanded={s.brushOpen} onClick={() => setApp({ brushOpen: !s.brushOpen, colorOpen: false })}>{curBrush(s).name}</button>{sym}</>}
    {s.tool === 'select' && <><Seg label="Forme de sélection" value={s.selShape} onChange={(selShape) => setApp({ selShape })} options={[['rect', <BoxSelect key="r" />, 'Rectangle'], ['lasso', <Lasso key="l" />, 'Lasso'], ['wand', <WandSparkles key="w" />, 'Baguette magique']]} /><Seg label="Mode" value={s.selMode} onChange={(selMode) => setApp({ selMode })} options={[['replace', 'Nouvelle'], ['add', 'Ajouter'], ['subtract', 'Retirer']]} />{s.selShape === 'wand' && tol}</>}
    {s.tool === 'fill' && <>{tol}<button type="button" className={`chip ${s.contiguous ? 'on' : ''}`} aria-pressed={s.contiguous} onClick={() => setApp({ contiguous: !s.contiguous })}>Zone contiguë</button><button type="button" className={`chip ${s.sampleAll ? 'on' : ''}`} aria-pressed={s.sampleAll} onClick={() => setApp({ sampleAll: !s.sampleAll })}>Tous les calques</button></>}
    {s.tool === 'gradient' && <><Seg label="Type" value={s.gradKind} onChange={(gradKind) => setApp({ gradKind })} options={[['linear', 'Linéaire'], ['radial', 'Radial']]} /><Seg label="Vers" value={s.gradTo} onChange={(gradTo) => setApp({ gradTo })} options={[['secondary', 'Secondaire'], ['transparent', 'Transparent']]} /><button type="button" className={`chip ${s.gradDither ? 'on' : ''}`} aria-pressed={s.gradDither} title="Tramage ordonné : garde deux couleurs nettes" onClick={() => setApp({ gradDither: !s.gradDither })}>Tramage</button></>}
    {s.tool === 'move' && <><button type="button" className={`chip ${s.wrapMove ? 'on' : ''}`} aria-pressed={s.wrapMove} title="Ce qui sort d’un côté revient de l’autre : pratique pour les raccords" onClick={() => setApp({ wrapMove: !s.wrapMove })}>Boucler</button>{flips}</>}
    {s.tool === 'transform' && <>{flips}{fl ? <><button type="button" className={`chip ${fl.f.smooth ? 'on' : ''}`} aria-pressed={fl.f.smooth} onClick={() => tools.setFloat({ smooth: !fl.f.smooth })}>Lisser</button><span className="mini num">{Math.round(Math.abs(fl.f.piece.w * fl.f.sx))} × {Math.round(Math.abs(fl.f.piece.h * fl.f.sy))} · {Math.round((fl.f.rot * 180) / Math.PI)}°</span><button type="button" className="chip" onClick={() => engine.cancelFloat()}><X /> Annuler</button><button type="button" className="chip on" onClick={() => engine.commitFloat()}><Check /> Appliquer</button></> : <button type="button" className="chip" onClick={() => tools.beginTransform()}>Saisir le calque</button>}</>}
    {s.tool === 'picker' && <span className="mini num">{s.primary}</span>}
    {(s.tool === 'hand' || s.tool === 'zoom') && <span className="mini">{s.tool === 'hand' ? 'Glissez pour déplacer la vue ou tourner le modèle.' : 'Glissez vers le haut pour agrandir.'}</span>}
    {sel && !fl && <><span className="sep" /><button type="button" className="chip" onClick={() => tools.copy()}>Copier</button><button type="button" className="chip" onClick={() => tools.fillSelection()}>Remplir</button><button type="button" className="chip" onClick={() => tools.clear()}>Effacer</button><button type="button" className="chip" onClick={() => tools.invert()}>Inverser</button><button type="button" className="chip" onClick={() => engine.setSel(null)}><X /> Désélectionner</button></>}
  </div>;
}

/** Trace un trait d'essai avec la vraie fonction de couverture du moteur. */
function StrokePreview({ b, w = 150, h = 34 }: { b: Brush; w?: number; h?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!, x = c.getContext('2d')!, img = x.createImageData(w, h), m = new Float32Array(w * h), base = Math.min(h / 2 - 3, Math.max(2, 2 + Math.log2(b.size) * 2.2));
    const step = Math.max(1, base * 2 * b.spacing);
    for (let t = 12; t < w - 12; t += step) {
      const k = (t - 12) / (w - 24), p = Math.sin(k * Math.PI), r = b.pressureSize ? Math.max(0.7, base * p) : base, s = b.flow * (b.pressureOpacity ? p : 1), j = b.scatter ? (Math.sin(t * 91) * Math.min(10, b.scatter * 2)) : 0, cy = h / 2 + Math.sin(k * 6.3) * (h / 2 - base - 2) * 0.6 + j, cx = t;
      for (let y = Math.max(0, Math.floor(cy - r - 1)); y < Math.min(h, cy + r + 2); y++) for (let q = Math.max(0, Math.floor(cx - r - 1)); q < Math.min(w, cx + r + 2); q++) { const v = coverage(b, q + 0.5 - cx, y + 0.5 - cy, r, q, y) * s, i = y * w + q; m[i] = b.buildUp ? m[i] + v * (1 - m[i]) : Math.max(m[i], v); }
    }
    for (let i = 0; i < m.length; i++) { img.data.set([236, 232, 225, m[i] * 255], i * 4); }
    x.putImageData(img, 0, 0);
  }, [b, w, h]);
  return <canvas ref={ref} width={w} height={h} className="stroke" aria-hidden />;
}
export function BrushPanel() {
  const s = useApp(), b = curBrush(s);
  const choose = (id: string) => setApp(s.tool === 'eraser' ? { eraserId: id } : { brushId: id, tool: 'brush' });
  const addBrush = (n: Brush) => { setApp({ brushes: [...useApp.getState().brushes, n], ...(s.tool === 'eraser' ? { eraserId: n.id } : { brushId: n.id }) }); };
  const fork = () => addBrush({ ...b, id: 'b' + Date.now().toString(36), name: `${b.name} perso`, builtin: false });
  const imp = async () => {
    for (const { file } of await pickFiles({ accept: '.nxbrush,.json,image/*' })) try {
      if (/\.(nxbrush|json)$/i.test(file.name)) { const l = parseBrushes(await file.text()); if (!l.length) throw new Error('aucun pinceau dans ce fichier'); setApp({ brushes: [...useApp.getState().brushes, ...l] }); toast(`${l.length} pinceau(x) importé(s).`, 'ok'); }
      else addBrush(await tipBrush(file));
    } catch (e) { toast(`${file.name} : ${(e as Error).message}`, 'error'); }
  };
  const exp = () => { const mine = s.brushes.filter((x) => !x.builtin); download(new Blob([utf8(JSON.stringify({ app: 'Noxara Texture Studio', brushes: mine.length ? mine : [b] }, null, 2)) as BlobPart]), 'pinceaux.nxbrush'); };
  return <div className="pop brushpop" role="dialog" aria-label="Pinceaux">
    <header><h2>{s.tool === 'eraser' ? 'Gomme' : 'Pinceaux'}</h2><Btn tip="Importer des pinceaux ou une image comme empreinte" className="sm" onClick={() => void imp()}><Upload /></Btn><Btn tip="Exporter mes pinceaux" className="sm" onClick={exp}><Download /></Btn><Btn tip="Créer un pinceau à partir de celui-ci" className="sm" onClick={fork}><Plus /></Btn><Btn tip="Fermer" className="sm" onClick={() => setApp({ brushOpen: false })}><X /></Btn></header>
    <div className="cols"><div className="blist">{s.brushes.map((x) => <button key={x.id} type="button" aria-pressed={x.id === b.id} className={x.id === b.id ? 'on' : ''} onClick={() => choose(x.id)}><span>{x.name}</span><StrokePreview b={x} /></button>)}</div>
      <div className="bset">
        {b.builtin ? <h3>{b.name}</h3> : <div className="row"><input aria-label="Nom du pinceau" value={b.name} onChange={(e) => patchBrush({ name: e.target.value })} /><Btn tip="Supprimer ce pinceau" className="sm" onClick={() => setApp({ brushes: s.brushes.filter((x) => x.id !== b.id), brushId: s.brushId === b.id ? 'pixel' : s.brushId, eraserId: s.eraserId === b.id ? 'pixel' : s.eraserId })}><Trash2 /></Btn></div>}
        <Slider label="Taille" value={b.size} min={1} max={128} step={1} fmt={(v) => `${v} px`} onChange={(size) => patchBrush({ size })} />
        <Slider label="Opacité" value={b.opacity} min={0.01} onChange={(opacity) => patchBrush({ opacity })} />
        {b.kind === 'round' && <Slider label="Dureté" value={b.hardness} onChange={(hardness) => patchBrush({ hardness })} />}
        <Slider label="Espacement" value={b.spacing} min={0.05} max={2} onChange={(spacing) => patchBrush({ spacing })} />
        <Slider label="Débit" value={b.flow} min={0.01} onChange={(flow) => patchBrush({ flow, buildUp: flow < 1 })} />
        <Slider label="Lissage du trait" value={b.smoothing} max={0.9} onChange={(smoothing) => patchBrush({ smoothing })} />
        <Slider label="Dispersion" value={b.scatter} max={16} step={0.5} fmt={(v) => `${v} px`} onChange={(scatter) => patchBrush({ scatter })} />
        {b.kind === 'tip' && <Slider label="Angle" value={b.angle} min={0} max={360} step={5} fmt={(v) => `${v}°`} onChange={(angle) => patchBrush({ angle })} />}
        <Select label="Grain" value={b.grain} options={{ none: 'Aucun', noise: 'Bruit', dither: 'Tramage', canvas: 'Toile' }} onChange={(grain) => patchBrush({ grain })} />
        {b.grain !== 'none' && <Slider label="Force du grain" value={b.grainAmount} onChange={(grainAmount) => patchBrush({ grainAmount })} />}
        {b.kind !== 'tip' && <Toggle label="Bords nets (pixel art)" on={b.kind === 'pixel'} onChange={(v) => patchBrush({ kind: v ? 'pixel' : 'round' })} />}
        {b.kind === 'pixel' && <Toggle label="Forme carrée" on={!!b.square} onChange={(square) => patchBrush({ square })} />}
        <Toggle label="Pression → taille" on={b.pressureSize} onChange={(pressureSize) => patchBrush({ pressureSize })} /><Toggle label="Pression → opacité" on={b.pressureOpacity} onChange={(pressureOpacity) => patchBrush({ pressureOpacity })} />
      </div></div>
  </div>;
}
async function tipBrush(f: File): Promise<Brush> {
  const i = await decodeImage(f), k = Math.min(1, 128 / Math.max(i.w, i.h));
  const r = k < 1 ? resizeBuf(i, Math.max(1, Math.round(i.w * k)), Math.max(1, Math.round(i.h * k)), 'area') : i;
  let opaque = true;
  for (let q = 3; q < r.data.length; q += 4) if (r.data[q] < 250) { opaque = false; break; }
  // Image sans transparence : le noir devient l'encre, comme pour une empreinte scannée.
  let s = '';
  for (let q = 0; q < r.data.length; q += 4) s += String.fromCharCode(opaque ? 255 - Math.round(0.3 * r.data[q] + 0.59 * r.data[q + 1] + 0.11 * r.data[q + 2]) : r.data[q + 3]);
  return { ...curBrush(), id: 'b' + Date.now().toString(36), name: f.name.replace(/\.\w+$/, '').slice(0, 40), builtin: false, kind: 'tip', size: 16, spacing: 0.25, hardness: 1, flow: 1, buildUp: false, grain: 'none', scatter: 0, tip: { w: r.w, h: r.h, data: btoa(s) } };
}

export function ColorPanel() {
  const s = useApp(), [hsv, setHsv] = useState<[number, number, number]>(() => rgbToHsv(...hexToRgb(s.primary))), [txt, setTxt] = useState(s.primary), last = useRef(s.primary);
  useEffect(() => { if (s.primary !== last.current) { last.current = s.primary; const n = rgbToHsv(...hexToRgb(s.primary)); setHsv((o) => [n[1] && n[2] ? n[0] : o[0], n[1], n[2]]); } setTxt(s.primary); }, [s.primary]);
  const put = (h: [number, number, number]) => { setHsv(h); const hex = rgbToHex(...hsvToRgb(...h)); last.current = hex; setApp({ primary: hex }); };
  const sq = useRef<HTMLDivElement>(null);
  const drag = (e: React.PointerEvent) => { const r = sq.current!.getBoundingClientRect(); put([hsv[0], Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), 1 - Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]); };
  useApp((k) => k.rev.docs);
  const texCols = (() => {
    const b = engine.tex && engine.display(engine.tex), n = new Map<string, number>();
    if (b) { const st = Math.max(1, Math.floor((b.w * b.h) / 4096)); for (let i = 0; i < b.w * b.h; i += st) if (b.data[i * 4 + 3] > 40) { const h = rgbToHex(b.data[i * 4], b.data[i * 4 + 1], b.data[i * 4 + 2]); n.set(h, (n.get(h) ?? 0) + 1); } }
    const lum = (h: string) => { const [r, g, c] = hexToRgb(h); return 0.3 * r + 0.59 * g + 0.11 * c; };
    return [...n].sort((a, c) => c[1] - a[1]).slice(0, 24).map((e) => e[0]).sort((a, c) => lum(a) - lum(c));
  })();
  const Row = ({ title, list, action }: { title: string; list: string[]; action?: React.ReactNode }) => <><h3>{title}{action}</h3><div className="pal">{list.length ? list.map((c) => <button key={c} type="button" style={{ background: c }} title={c} aria-label={c} onClick={() => setApp({ primary: c })} onContextMenu={(e) => { e.preventDefault(); setApp({ secondary: c }); }} />) : <small>Vide pour l’instant</small>}</div></>;
  return <div className="pop colorpop" role="dialog" aria-label="Couleurs">
    <header><h2>Couleurs</h2><Btn tip="Fermer" className="sm" onClick={() => setApp({ colorOpen: false })}><X /></Btn></header>
    <div ref={sq} className="sq" role="slider" tabIndex={0} aria-label="Saturation et luminosité" aria-valuetext={s.primary} aria-valuenow={Math.round(hsv[2] * 100)} style={{ background: `linear-gradient(transparent,#000),linear-gradient(90deg,#fff,hsl(${hsv[0]} 100% 50%))` }} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag(e); }} onPointerMove={(e) => { if (e.buttons) drag(e); }}
      onKeyDown={(e) => { const d = { ArrowUp: [0, 0.02], ArrowDown: [0, -0.02], ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0] }[e.key]; if (d) { e.preventDefault(); put([hsv[0], Math.min(1, Math.max(0, hsv[1] + d[0])), Math.min(1, Math.max(0, hsv[2] + d[1]))]); } }}><i style={{ left: `${hsv[1] * 100}%`, top: `${(1 - hsv[2]) * 100}%`, background: s.primary }} /></div>
    <input className="hue" type="range" min={0} max={359} value={hsv[0]} aria-label="Teinte" onChange={(e) => put([+e.target.value, hsv[1], hsv[2]])} />
    <div className="row"><input aria-label="Code hexadécimal" className="hex" value={txt} onChange={(e) => { setTxt(e.target.value); if (/^#?[0-9a-f]{6}$/i.test(e.target.value)) setApp({ primary: '#' + e.target.value.replace('#', '').toLowerCase() }); }} /><span className="grow" /><button type="button" className="chip" onClick={() => setApp({ primary: s.secondary, secondary: s.primary })}><i className="sw2" style={{ background: s.primary }} /><ArrowLeftRight /><i className="sw2" style={{ background: s.secondary }} /></button></div>
    <Row title="Dans cette texture" list={texCols} /><Row title="Récentes" list={s.recent} />
    <Row title="Ma palette" list={s.palette} action={<button type="button" className="link" onClick={() => setApp({ palette: s.palette.includes(s.primary) ? s.palette.filter((c) => c !== s.primary) : [...s.palette, s.primary] })}>{s.palette.includes(s.primary) ? 'Retirer' : 'Ajouter'}</button>} />
  </div>;
}
