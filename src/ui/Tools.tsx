import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowLeftRight, Blend, BoxSelect, Brush as BrushI, Check, Download, Eraser, FlipHorizontal2, FlipVertical2, Grid2x2, Hand, Lasso, Move, PaintBucket, Pencil, PenLine, Pipette, Plus, Pointer, Redo2, RotateCcw, RotateCw, Settings2, SprayCan, Star, Trash2, Undo2, Upload, WandSparkles, X, ZoomIn, Scaling, SquareSplitHorizontal, SquareSplitVertical, Sparkles } from 'lucide-react';
import { coverage, parseBrushes, type Brush } from '../core/brush';
import { PALETTES } from '../core/fx';
import { NO_ADJUST, resizeBuf, type Adjust } from '../core/ops';
import { hexToRgb, hsvToRgb, rgbToHex, rgbToHsv } from '../core/pixels';
import { engine } from '../state/engine';
import { decodeImage, download, pickFiles } from '../state/io';
import { brushKey, curBrush, isStroke, openDialog, patchBrush, setApp, toast, useApp, type Tool } from '../state/store';
import { tools } from '../state/tools';
import { utf8 } from '../core/zip';
import { fingerPaints } from './gestures';
import { ModelBar } from './Model';
import { Btn, Floating, Select, Seg, Slider, Toggle } from './bits';

export const TOOLS: Record<Tool, [string, typeof BrushI, string]> = {
  brush: ['Pinceau', BrushI, 'B'], smudge: ['Estompe', Pointer, 'S'], eraser: ['Gomme', Eraser, 'E'], select: ['Sélection', Lasso, 'M'], picker: ['Pipette', Pipette, 'I'], fill: ['Pot de peinture', PaintBucket, 'G'],
  gradient: ['Dégradé', Blend, 'D'], move: ['Déplacement', Move, 'V'], transform: ['Transformation', Scaling, 'T'], hand: ['Main (déplacer la vue)', Hand, 'H'], zoom: ['Zoom', ZoomIn, 'Z'],
};
export function selectTool(t: Tool) {
  const s = useApp.getState();
  if (t === s.tool && isStroke(t)) { setApp({ brushOpen: !s.brushOpen, menu: null }); return; }
  if (s.tool === 'transform') engine.commitFloat();
  setApp({ tool: t, brushOpen: s.brushOpen && isStroke(t) });
  if (t === 'transform') { if (s.view === '3d') setApp({ view: 'split' }); tools.beginTransform(); }
}
/** Bouton d'outil. `also` : outil voisin, accessible ensuite depuis la barre d'options. */
export function ToolBtn({ t, also }: { t: Tool; also?: Tool }) {
  const cur = useApp((s) => s.tool), [l, I, k] = TOOLS[t];
  return <Btn tip={`${l} (${k})`} on={cur === t || cur === also} onClick={() => selectTool(t)}><I /></Btn>;
}
/** Colonne flottante : taille, pipette, opacité, annuler, rétablir. */
export function Rail() {
  const s = useApp(), b = curBrush(s), h = engine.history, d = 4 + Math.sqrt((b.size - 1) / 127) * 16, last = useRef<Tool>('brush');
  return <aside className="glass rail" aria-label="Taille, opacité et historique">
    <span className="dotsize" aria-hidden><i style={{ width: d, height: d, borderRadius: b.square ? 2 : '50%', opacity: 0.3 + b.opacity * 0.7 }} /></span>
    <VSlider label="Taille" value={Math.sqrt((b.size - 1) / 127)} text={`${b.size} px`} onChange={(v) => patchBrush({ size: Math.max(1, Math.round(1 + v * v * 127)) })} />
    <button type="button" className={`modify ${s.tool === 'picker' ? 'on' : ''}`} title="Pipette (I)" aria-label="Pipette (I)" aria-pressed={s.tool === 'picker'} onClick={() => { if (s.tool === 'picker') selectTool(last.current); else { last.current = s.tool; selectTool('picker'); } }} />
    <VSlider label="Opacité" value={b.opacity} text={`${Math.round(b.opacity * 100)} %`} onChange={(v) => patchBrush({ opacity: Math.max(0.01, Math.round(v * 100) / 100) })} />
    <hr />
    <Btn tip="Annuler (Ctrl+Z)" className="sm" disabled={!h.pos && !engine.float && !engine.adj} onClick={() => engine.undo()}><Undo2 /></Btn><Btn tip="Rétablir (Ctrl+Maj+Z)" className="sm" disabled={h.pos >= h.entries.length} onClick={() => engine.redo()}><Redo2 /></Btn>
  </aside>;
}
function VSlider({ label, value, text, onChange }: { label: string; value: number; text: string; onChange: (v: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState(false);
  const set = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); onChange(Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height))); };
  return <div className="vs"><div ref={ref} role="slider" tabIndex={0} title={label} aria-label={label} aria-orientation="vertical" aria-valuenow={Math.round(value * 100)} aria-valuetext={text} aria-valuemin={0} aria-valuemax={100} className="vtrack" style={{ '--p': value } as React.CSSProperties}
    onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setHeld(true); set(e); }} onPointerMove={(e) => { if (e.buttons) set(e); }} onPointerUp={() => setHeld(false)} onPointerCancel={() => setHeld(false)} onKeyDown={(e) => { const d = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05 }[e.key]; if (d) { e.preventDefault(); onChange(Math.min(1, Math.max(0, value + d))); } }}><i /></div>{held && <output className="glass">{label} {text}</output>}</div>;
}

/** Options de l'outil courant, au-dessus du canevas. */
export function ContextBar() {
  const s = useApp(), rev = s.rev.sel, sel = engine.sel, fl = engine.float;
  void rev;
  if (engine.me && s.mode3d === 'model') return <ModelBar />;
  const sym = <><Btn tip={s.view === '3d' ? 'Symétrie gauche-droite du modèle' : 'Symétrie verticale'} className="sm" on={s.symX} onClick={() => setApp({ symX: !s.symX })}><SquareSplitHorizontal /></Btn><Btn tip={s.view === '3d' ? 'Symétrie avant-arrière du modèle' : 'Symétrie horizontale'} className="sm" on={s.symY} onClick={() => setApp({ symY: !s.symY })}><SquareSplitVertical /></Btn></>;
  const tol = <label className="mini">Tolérance<input type="range" min={0} max={0.6} step={0.01} value={s.tolerance} onChange={(e) => setApp({ tolerance: +e.target.value })} /></label>;
  const flips = <><Btn tip="Miroir horizontal" className="sm" onClick={() => tools.flip('h')}><FlipHorizontal2 /></Btn><Btn tip="Miroir vertical" className="sm" onClick={() => tools.flip('v')}><FlipVertical2 /></Btn><Btn tip="Tourner à gauche" className="sm" onClick={() => tools.rotate90(-1)}><RotateCcw /></Btn><Btn tip="Tourner à droite" className="sm" onClick={() => tools.rotate90(1)}><RotateCw /></Btn></>;
  const draws = fingerPaints(s), touch = s.penSeen || matchMedia('(any-pointer: coarse)').matches;
  return <div className="ctx glass" role="toolbar" aria-label="Options de l’outil">
    {touch && <Btn tip={draws ? 'Le doigt dessine. Toucher pour passer au stylet seul' : 'Stylet seul. Toucher pour peindre aussi avec le doigt'} className="sm" on={!draws} onClick={() => { setApp({ fingerDraws: draws ? 'never' : 'always' }); toast(draws ? 'Stylet seul : le doigt déplace la vue.' : 'Le doigt dessine.'); }}>{draws ? <Pointer /> : <PenLine />}</Btn>}
    {isStroke(s.tool) && <><button type="button" className="chip" aria-expanded={s.brushOpen} onClick={() => setApp({ brushOpen: !s.brushOpen, menu: null })}>{s.tool !== 'brush' && `${TOOLS[s.tool][0]} · `}{curBrush(s).name}</button>{sym}</>}
    {s.tool === 'select' && <><Seg label="Forme de sélection" value={s.selShape} onChange={(selShape) => setApp({ selShape })} options={[['rect', <BoxSelect key="r" />, 'Rectangle'], ['lasso', <Lasso key="l" />, 'Lasso'], ['wand', <WandSparkles key="w" />, 'Baguette magique']]} /><Seg label="Mode" value={s.selMode} onChange={(selMode) => setApp({ selMode })} options={[['replace', 'Nouvelle'], ['add', 'Ajouter'], ['subtract', 'Retirer']]} />{s.selShape === 'wand' && tol}</>}
    {(s.tool === 'fill' || s.tool === 'gradient') && <Seg label="Remplissage" value={s.tool} onChange={selectTool} options={[['fill', 'Pot'], ['gradient', 'Dégradé']]} />}
    {(s.tool === 'move' || s.tool === 'transform') && <Seg label="Type de transformation" value={s.tool} onChange={selectTool} options={[['transform', 'Transformer'], ['move', 'Déplacer']]} />}
    {s.tool === 'fill' && <>{tol}<button type="button" className={`chip ${s.contiguous ? 'on' : ''}`} aria-pressed={s.contiguous} onClick={() => setApp({ contiguous: !s.contiguous })}>Zone contiguë</button><button type="button" className={`chip ${s.sampleAll ? 'on' : ''}`} aria-pressed={s.sampleAll} onClick={() => setApp({ sampleAll: !s.sampleAll })}>Tous les calques</button></>}
    {s.tool === 'gradient' && <><Seg label="Type" value={s.gradKind} onChange={(gradKind) => setApp({ gradKind })} options={[['linear', 'Linéaire'], ['radial', 'Radial']]} /><Seg label="Vers" value={s.gradTo} onChange={(gradTo) => setApp({ gradTo })} options={[['secondary', 'Secondaire'], ['transparent', 'Transparent']]} /><button type="button" className={`chip ${s.gradDither ? 'on' : ''}`} aria-pressed={s.gradDither} title="Tramage ordonné : garde deux couleurs nettes" onClick={() => setApp({ gradDither: !s.gradDither })}>Tramage</button></>}
    {s.tool === 'move' && <><button type="button" className={`chip ${s.wrapMove ? 'on' : ''}`} aria-pressed={s.wrapMove} title="Ce qui sort d’un côté revient de l’autre : pratique pour les raccords" onClick={() => setApp({ wrapMove: !s.wrapMove })}>Boucler</button>{flips}</>}
    {s.tool === 'transform' && <>{flips}{fl ? <><button type="button" className={`chip ${fl.f.smooth ? 'on' : ''}`} aria-pressed={fl.f.smooth} onClick={() => tools.setFloat({ smooth: !fl.f.smooth })}>Lisser</button><span className="mini num">{Math.round(Math.abs(fl.f.piece.w * fl.f.sx))} × {Math.round(Math.abs(fl.f.piece.h * fl.f.sy))} · {Math.round((fl.f.rot * 180) / Math.PI)}°</span><button type="button" className="chip" onClick={() => engine.cancelFloat()}><X /> Annuler</button><button type="button" className="chip on" onClick={() => engine.commitFloat()}><Check /> Appliquer</button></> : <button type="button" className="chip" onClick={() => tools.beginTransform()}>Saisir le calque</button>}</>}
    {s.tool === 'picker' && <><i className="sw2" style={{ background: s.primary }} /><span className="mini num">{s.primary} · touchez une couleur</span></>}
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
const GROUPS: [string, typeof BrushI, string[]][] = [
  ['Pixel', Grid2x2, ['pixel', 'pixel-round', 'dither']], ['Dessin', Pencil, ['ink', 'sketch']], ['Peinture', BrushI, ['classic', 'soft', 'acrylic']],
  ['Aérographe', SprayCan, ['airbrush', 'glow', 'spray']], ['Textures', Sparkles, ['textured', 'stone', 'canvas']],
];
const MINE = 'Mes pinceaux';
const groupOf = (b: Brush) => GROUPS.find((g) => b.builtin && g[2].includes(b.id))?.[0] ?? MINE;
export function BrushPanel() {
  const s = useApp(), b = curBrush(s), [set, setSet] = useState(false), [g, setG] = useState(groupOf(b));
  const key = brushKey(s.tool), pickId = (id: string) => setApp(key === 'brushId' ? { brushId: id, tool: 'brush' } : { [key]: id });
  const addBrush = (n: Brush) => { setApp({ brushes: [...useApp.getState().brushes, n] }); pickId(n.id); setG(MINE); };
  const fork = () => { addBrush({ ...b, id: 'b' + Date.now().toString(36), name: `${b.name} perso`, builtin: false }); setSet(true); };
  const imp = async () => {
    for (const { file } of await pickFiles({ accept: '.nxbrush,.json,image/*' })) try {
      if (/\.(nxbrush|json)$/i.test(file.name)) { const l = parseBrushes(await file.text()); if (!l.length) throw new Error('aucun pinceau dans ce fichier'); setApp({ brushes: [...useApp.getState().brushes, ...l] }); setG(MINE); toast(`${l.length} pinceau(x) importé(s).`, 'ok'); }
      else addBrush(await tipBrush(file));
    } catch (e) { toast(`${file.name} : ${(e as Error).message}`, 'error'); }
  };
  const exp = () => { const mine = s.brushes.filter((x) => !x.builtin); download(new Blob([utf8(JSON.stringify({ app: 'Noxara Texture Studio', brushes: mine.length ? mine : [b] }, null, 2)) as BlobPart]), 'pinceaux.nxbrush'); };
  const list = s.brushes.filter((x) => groupOf(x) === g);
  const head = set ? <Btn tip="Retour à la bibliothèque" className="sm" onClick={() => setSet(false)}><ArrowLeft /></Btn> : <><Btn tip="Importer des pinceaux ou une image comme empreinte" className="sm" onClick={() => void imp()}><Upload /></Btn><Btn tip="Exporter mes pinceaux" className="sm" onClick={exp}><Download /></Btn><Btn tip="Régler ce pinceau" className="sm" onClick={() => setSet(true)}><Settings2 /></Btn><Btn tip="Créer un pinceau à partir de celui-ci" className="sm" onClick={fork}><Plus /></Btn></>;
  return <Floating id="brushes" title={set ? 'Réglages du pinceau' : { eraser: 'Gomme', smudge: 'Estompe' }[s.tool as 'eraser'] ?? 'Pinceaux'} className="brushpop" head={head} onClose={() => setApp({ brushOpen: false })}>
    {set ? <div className="bset">
      <StrokePreview b={b} w={290} h={56} />
      {b.builtin ? <h3>{b.name}</h3> : <div className="row"><input aria-label="Nom du pinceau" value={b.name} onChange={(e) => patchBrush({ name: e.target.value })} /><Btn tip="Supprimer ce pinceau" className="sm" onClick={() => { const id = (k: string) => (k === b.id ? 'pixel' : k); setApp({ brushes: s.brushes.filter((x) => x.id !== b.id), brushId: id(s.brushId), eraserId: id(s.eraserId), smudgeId: id(s.smudgeId) }); setSet(false); }}><Trash2 /></Btn></div>}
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
    </div> : <div className="cols">
      <div className="bgroups" role="group" aria-label="Familles de pinceaux">{[...GROUPS, [MINE, Star, []] as const].map(([n, I]) => <button key={n} type="button" aria-pressed={g === n} className={g === n ? 'on' : ''} onClick={() => setG(n)}><I /><span>{n}</span></button>)}</div>
      <div className="blist">{list.map((x) => <button key={x.id} type="button" aria-pressed={x.id === b.id} className={x.id === b.id ? 'on' : ''} title={x.id === b.id ? 'Régler ce pinceau' : undefined} onClick={() => (x.id === b.id ? setSet(true) : pickId(x.id))}><span>{x.name}</span><StrokePreview b={x} w={190} h={40} /></button>)}
        {!list.length && <p className="note">Créez un pinceau avec +, ou importez un fichier .nxbrush ou une image.</p>}</div></div>}
  </Floating>;
}
/** Réglages en direct du calque actif ; fermer le panneau ou dessiner les valide en une seule étape d'historique. */
export function AdjustPanel() {
  useApp((s) => s.rev.sel + s.rev.docs);
  useEffect(() => () => engine.commitAdjust(), []);
  const v = engine.adj?.v ?? NO_ADJUST, raf = useRef(0), [live, setLive] = useState<Adjust | null>(null), cur = live ?? v;
  const put = (p: Partial<Adjust>) => { const n = { ...cur, ...p }; setLive(n); cancelAnimationFrame(raf.current); raf.current = requestAnimationFrame(() => { engine.setAdjust(n); setLive(null); }); };
  const pc = (x: number) => `${Math.round(x * 100)} %`;
  return <Floating id="adjust" title="Ajustements" className="menupop adjust" onClose={() => setApp({ menu: null })}>
    <p className="note">{engine.layer?.name ?? 'Aucun calque'}{engine.sel ? ' · sélection' : ''}</p>
    <Slider label="Flou" value={cur.blur} max={12} step={0.25} fmt={(x) => `${x} px`} onChange={(blur) => put({ blur })} />
    <Slider label="Teinte" value={cur.hue} min={-180} max={180} step={1} fmt={(x) => `${x}°`} onChange={(hue) => put({ hue })} />
    <Slider label="Saturation" value={cur.sat} max={2} fmt={pc} onChange={(sat) => put({ sat })} />
    <Slider label="Luminosité" value={cur.bri} min={0.4} max={1.6} fmt={pc} onChange={(bri) => put({ bri })} />
    <Slider label="Contraste" value={cur.con} min={0.5} max={1.8} fmt={pc} onChange={(con) => put({ con })} />
    <button type="button" className="act" data-testid="fx" onClick={() => { setApp({ menu: null }); openDialog('fx'); }}><Sparkles /> Atelier : palette, contour, raccord, motif…</button>
    <div className="row"><button type="button" className="act" disabled={!engine.adj} onClick={() => engine.setAdjust(null)}>Réinitialiser</button><button type="button" className="act sky" disabled={!engine.adj} onClick={() => engine.commitAdjust()}>Appliquer</button></div>
  </Floating>;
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

const TABS = [['disc', 'Disque'], ['classic', 'Classique'], ['harmony', 'Harmonies'], ['value', 'Valeurs'], ['palettes', 'Palettes']] as const;
const clamp1 = (v: number) => Math.min(1, Math.max(0, v));
export function ColorPanel() {
  const s = useApp(), [hsv, setHsv] = useState<[number, number, number]>(() => rgbToHsv(...hexToRgb(s.primary))), [txt, setTxt] = useState(s.primary), last = useRef(s.primary);
  useEffect(() => { if (s.primary !== last.current) { last.current = s.primary; const n = rgbToHsv(...hexToRgb(s.primary)); setHsv((o) => [n[1] && n[2] ? n[0] : o[0], n[1], n[2]]); } setTxt(s.primary); }, [s.primary]);
  const put = (h: [number, number, number]) => { setHsv(h); const hex = rgbToHex(...hsvToRgb(...h)); last.current = hex; setApp({ primary: hex }); };
  const rgb = hexToRgb(s.primary), at = (h: number, a = hsv[1], v = hsv[2]) => rgbToHex(...hsvToRgb(((h % 360) + 360) % 360, a, v));
  useApp((k) => k.rev.docs);
  const swap = <button type="button" className="swap" title="Échanger les couleurs (X)" aria-label="Échanger avec la couleur secondaire (X)" onClick={() => setApp({ primary: s.secondary, secondary: s.primary })}><i className="sw2" style={{ background: s.primary }} /><ArrowLeftRight /><i className="sw2" style={{ background: s.secondary }} /></button>;
  const num = (l: string, name: string, v: number, max: number, g: string, set: (v: number) => void) => <div className="val" key={name}><span>{l}</span><input type="range" className="grad" aria-label={name} min={0} max={max} value={v} style={{ '--g': g } as React.CSSProperties} onChange={(e) => set(+e.target.value)} /><input type="number" aria-label={`${name}, valeur`} min={0} max={max} value={v} onChange={(e) => set(Math.min(max, Math.max(0, Math.round(+e.target.value) || 0)))} /></div>;
  const chan = (i: number, v: number) => { const c = [...rgb] as [number, number, number]; c[i] = v; return rgbToHex(...c); };
  const hex = <div className="row hexrow"><span>Hexadécimal</span><input aria-label="Code hexadécimal" className="hex" value={txt} onChange={(e) => { setTxt(e.target.value); if (/^#?[0-9a-f]{6}$/i.test(e.target.value)) setApp({ primary: '#' + e.target.value.replace('#', '').toLowerCase() }); }} /></div>;
  const dot = (c: string) => <button key={c} type="button" style={{ background: c }} title={c} aria-label={c} onClick={() => setApp({ primary: c })} onContextMenu={(e) => { e.preventDefault(); setApp({ secondary: c }); }} />;
  const H = hsv[0], harmonies: [string, number[]][] = [['Complémentaire', [0, 180]], ['Analogues', [-30, 0, 30]], ['Triade', [0, 120, 240]], ['Complémentaires adjacentes', [0, 150, 210]], ['Tétrade', [0, 90, 180, 270]]];
  return <Floating id="colors" title="Couleurs" className="colorpop" head={swap} onClose={() => setApp({ colorOpen: false })}><div className="cbody">
    {s.colorTab === 'value' && <>{num('T', 'Teinte', Math.round(H), 360, 'red,#ff0,#0f0,#0ff,#00f,#f0f,red', (v) => put([Math.min(v, 359.9), hsv[1], hsv[2]]))}{num('S', 'Saturation', Math.round(hsv[1] * 100), 100, `${at(H, 0)},${at(H, 1)}`, (v) => put([H, v / 100, hsv[2]]))}{num('L', 'Luminosité', Math.round(hsv[2] * 100), 100, `#000,${at(H, hsv[1], 1)}`, (v) => put([H, hsv[1], v / 100]))}<hr />
      {(['Rouge', 'Vert', 'Bleu'] as const).map((n, i) => num('RVB'[i], n, rgb[i], 255, `${chan(i, 0)},${chan(i, 255)}`, (v) => setApp({ primary: chan(i, v) })))}{hex}</>}
    {s.colorTab === 'disc' && <><Wheel hsv={hsv} put={put} />{hex}</>}
    {s.colorTab === 'classic' && <><Square hsv={hsv} put={put} /><input className="hue" type="range" min={0} max={359} value={H} aria-label="Teinte" onChange={(e) => put([+e.target.value, hsv[1], hsv[2]])} />{hex}</>}
    {s.colorTab === 'harmony' && harmonies.map(([n, l]) => <div key={n} className="harm"><small>{n}</small><div>{l.map((d) => dot(at(H + d)))}</div></div>)}
    {s.colorTab === 'palettes' && <Palettes dot={dot} />}
    <div className="ctabs" role="tablist" aria-label="Modes de couleur">{TABS.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={s.colorTab === k} title={l} aria-label={l} className={s.colorTab === k ? 'on' : ''} onClick={() => setApp({ colorTab: k })}><i className={`ic-${k}`}>{k === 'harmony' ? 'Y' : ''}</i></button>)}</div>
  </div></Floating>;
}
type Hsv = [number, number, number];
function Palettes({ dot }: { dot: (c: string) => React.ReactNode }) {
  const s = useApp(), b = engine.tex && engine.display(engine.tex), n = new Map<string, number>();
  if (b) { const st = Math.max(1, Math.floor((b.w * b.h) / 4096)); for (let i = 0; i < b.w * b.h; i += st) if (b.data[i * 4 + 3] > 40) { const h = rgbToHex(b.data[i * 4], b.data[i * 4 + 1], b.data[i * 4 + 2]); n.set(h, (n.get(h) ?? 0) + 1); } }
  const lum = (h: string) => { const [r, g, c] = hexToRgb(h); return 0.3 * r + 0.59 * g + 0.11 * c; };
  const tex = [...n].sort((a, c) => c[1] - a[1]).slice(0, 24).map((e) => e[0]).sort((a, c) => lum(a) - lum(c)), has = s.palette.includes(s.primary);
  const row = (title: string, list: string[], action?: React.ReactNode) => <><h3>{title}{action}</h3><div className="pal">{list.length ? list.map(dot) : <small>Vide pour l’instant</small>}</div></>;
  const load = async () => { const [f] = await pickFiles({ accept: '.hex,.gpl,.txt', multiple: false }); if (!f) return; const t = await f.file.text(), l = /GIMP/i.test(t) ? [...t.matchAll(/^\s*(\d+)\s+(\d+)\s+(\d+)/gm)].map((m) => rgbToHex(+m[1], +m[2], +m[3])) : [...t.matchAll(/#?\b([0-9a-f]{6})\b/gi)].map((m) => `#${m[1].toLowerCase()}`); if (!l.length) { toast('Aucune couleur trouvée dans ce fichier.', 'error'); return; } setApp({ palette: [...new Set([...s.palette, ...l])].slice(0, 256) }); toast(`${l.length} couleurs ajoutées à votre palette.`, 'ok'); };
  return <>{row('Dans cette texture', tex, <button type="button" className="link" onClick={() => setApp({ palette: [...new Set([...s.palette, ...tex])] })}>Tout garder</button>)}{row('Récentes', s.recent)}{row('Ma palette', s.palette, <button type="button" className="link" onClick={() => setApp({ palette: has ? s.palette.filter((c) => c !== s.primary) : [...s.palette, s.primary] })}>{has ? 'Retirer' : 'Ajouter'}</button>)}<div className="row"><button type="button" className="link" onClick={() => void load()}>Importer</button><button type="button" className="link" disabled={!s.palette.length} onClick={() => download(new Blob([s.palette.map((c) => c.slice(1)).join('\n')]), 'palette.hex')}>Exporter</button><button type="button" className="link" disabled={!s.palette.length} onClick={() => setApp({ palette: [] })}>Vider</button></div>{PALETTES.map(([n, l]) => <div key={n}>{row(n, l)}</div>)}</>;
}
function Square({ hsv, put }: { hsv: Hsv; put: (h: Hsv) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); put([hsv[0], clamp1((e.clientX - r.left) / r.width), 1 - clamp1((e.clientY - r.top) / r.height)]); };
  return <div ref={ref} className="sq" role="slider" tabIndex={0} aria-label="Saturation et luminosité" aria-valuetext={`${Math.round(hsv[1] * 100)} %, ${Math.round(hsv[2] * 100)} %`} aria-valuenow={Math.round(hsv[2] * 100)} style={{ background: `linear-gradient(transparent,#000),linear-gradient(90deg,#fff,hsl(${hsv[0]} 100% 50%))` }} onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); drag(e); }} onPointerMove={(e) => { if (e.buttons) { e.stopPropagation(); drag(e); } }}
    onKeyDown={(e) => { const d = { ArrowUp: [0, 0.02], ArrowDown: [0, -0.02], ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0] }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); put([hsv[0], clamp1(hsv[1] + d[0]), clamp1(hsv[2] + d[1])]); } }}><i style={{ left: `${hsv[1] * 100}%`, top: `${(1 - hsv[2]) * 100}%`, background: rgbToHex(...hsvToRgb(...hsv)) }} /></div>;
}
/** Anneau de teinte autour du carré saturation / luminosité. */
function Wheel({ hsv, put }: { hsv: Hsv; put: (h: Hsv) => void }) {
  const ref = useRef<HTMLDivElement>(null), a = ((hsv[0] - 90) * Math.PI) / 180;
  const drag = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); put([(Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) * 180 / Math.PI + 450) % 360, hsv[1], hsv[2]]); };
  return <div ref={ref} className="wheel" role="slider" tabIndex={0} aria-label="Teinte" aria-valuemin={0} aria-valuemax={359} aria-valuenow={Math.round(hsv[0])} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag(e); }} onPointerMove={(e) => { if (e.buttons && e.currentTarget.hasPointerCapture(e.pointerId)) drag(e); }}
    onKeyDown={(e) => { const d = { ArrowUp: 3, ArrowRight: 3, ArrowDown: -3, ArrowLeft: -3 }[e.key]; if (d) { e.preventDefault(); put([(hsv[0] + d + 360) % 360, hsv[1], hsv[2]]); } }}><b style={{ left: `${50 + Math.cos(a) * 45}%`, top: `${50 + Math.sin(a) * 45}%`, background: `hsl(${hsv[0]} 100% 50%)` }} /><Square hsv={hsv} put={put} /></div>;
}
