import { useEffect, useMemo, useRef, useState } from 'react';
import { frameSize } from '../core/animation';
import { addLayer } from '../core/layers';
import { diff, histogram, jitter, makePalette, outline, PALETTES, pattern, PATTERNS, replaceColor, seamless, seamScore, toPalette, type Pattern, type RGB } from '../core/fx';
import { tintBuf } from '../core/ops';
import { cloneBuf, newBuf, readRect, rgbToHex, type Buf, type Rect } from '../core/pixels';
import { engine } from '../state/engine';
import { closeDialog, toast, useApp } from '../state/store';
import { rawColor } from '../state/tools';
import { Dialog, Seg, Select, Slider, Toggle } from './bits';
import { bufCanvas } from './thumbs';

type Kind = 'palette' | 'replace' | 'outline' | 'seam' | 'pattern' | 'grain';
const KINDS: [Kind, string][] = [['palette', 'Palette'], ['replace', 'Couleur'], ['outline', 'Contour'], ['seam', 'Raccord'], ['pattern', 'Motif'], ['grain', 'Grain']];
const LABEL: Record<Kind, string> = { palette: 'Palette réduite', replace: 'Couleur remplacée', outline: 'Contour', seam: 'Raccord des bords', pattern: 'Motif', grain: 'Grain' };
/** Image agrandie sans flou, répétée `tile` fois. */
function Zoom({ b, r, tile = 1, size, label }: { b: Buf; r: Rect; tile?: number; size: number; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!, x = c.getContext('2d')!, k = Math.min(c.width / (r.w * tile), c.height / (r.h * tile)), part = newBuf(r.w, r.h, readRect(b, r)), w = r.w * k, h = r.h * k, ox = (c.width - w * tile) / 2, oy = (c.height - h * tile) / 2;
    x.clearRect(0, 0, c.width, c.height);
    x.imageSmoothingEnabled = k < 0.7;
    for (let j = 0; j < tile; j++) for (let i = 0; i < tile; i++) x.drawImage(bufCanvas(part), ox + i * w, oy + j * h, w, h);
  }, [b, r, tile]);
  return <canvas ref={ref} width={size * 2} height={size * 2} className="thumb check zoomed" style={{ width: size, height: size }} role="img" aria-label={label} />;
}
/** Atelier : effets locaux avec aperçu, posés par défaut sur un nouveau calque. */
export function FxDialog({ start }: { start?: Kind }) {
  const s = useApp(), path = engine.tex!, d = engine.doc!, region = useMemo(() => engine.region(path), [path]), tint = engine.tintOf(path), anim = frameSize(d.w, d.h, d.anim);
  const [kind, setKind] = useState<Kind>(start ?? 'palette'), [onto, setOnto] = useState<'new' | 'layer'>('new'), [all, setAll] = useState(true);
  const [pal, setPal] = useState<string>('auto'), [n, setN] = useState(8), [dither, setDither] = useState(0), [from, setFrom] = useState(''), [to, setTo] = useState(s.primary), [tol, setTol] = useState(0.12), [shade, setShade] = useState(true);
  const [where, setWhere] = useState<'out' | 'in'>('out'), [corners, setCorners] = useState(false), [auto, setAuto] = useState(false), [band, setBand] = useState(Math.max(2, Math.round(region.w / 8))), [axis, setAxis] = useState<'both' | 'h' | 'v'>('both');
  const [pt, setPt] = useState<Pattern>('checker'), [step, setStep] = useState(Math.max(1, Math.round(region.w / 4))), [clear, setClear] = useState(false), [amount, setAmount] = useState(0.15), [seed, setSeed] = useState(1);
  const layer = engine.layer, canLayer = layer?.type === 'raster' && !layer.locked, sel = engine.sel?.path === path ? engine.sel.mask : null;
  const src = useMemo(() => (onto === 'layer' && canLayer ? layer!.buf! : engine.display(path)!), [onto, path, layer]), hist = useMemo(() => histogram(src, region), [src, region]);
  const main = from || rgbToHex(...((hist[0]?.[0] ?? [128, 128, 128]).map((v, i) => Math.round(v * (tint?.[i] ?? 1))) as RGB));
  const run = (r: Rect): Buf => {
    const raw = (h: string) => rawColor(h, path).slice(0, 3) as RGB;
    switch (kind) {
      case 'palette': return toPalette(src, r, pal === 'auto' ? makePalette(histogram(src, r, sel), n) : (pal === 'mine' ? s.palette : PALETTES[+pal][1]).map(raw), dither, sel);
      case 'replace': return replaceColor(src, r, raw(main), raw(to), tol, shade, sel);
      case 'outline': return outline(src, r, raw(s.primary), where, corners, auto, sel);
      case 'seam': return seamless(src, r, band, axis, sel);
      case 'pattern': { const p = pattern(src.w, src.h, r, pt, step, raw(s.primary), clear ? null : raw(s.secondary), seed); if (sel) for (let k = 0; k < sel.length; k++) if (!sel[k]) p.data.fill(0, k * 4, k * 4 + 4); return p; }
      case 'grain': return jitter(src, r, amount, seed, sel);
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const out = useMemo(() => run(region), [kind, src, pal, n, dither, main, to, tol, shade, where, corners, auto, band, axis, pt, step, clear, amount, seed, s.primary, s.secondary, s.palette]);
  const over = (b: Buf) => { if (kind !== 'pattern') return b; const o = cloneBuf(src); for (let i = 0; i < o.data.length; i += 4) if (b.data[i + 3]) o.data.set(b.data.subarray(i, i + 4), i); return o; };
  const see = (b: Buf) => (tint ? tintBuf(b, tint) : b), shown = useMemo(() => see(over(out)), [out]), before = useMemo(() => see(src), [src]), sc = kind === 'seam' ? [seamScore(src, region), seamScore(out, region)] : null;
  const apply = () => {
    const rects: Rect[] = anim.count > 1 && all && !s.fullStrip ? Array.from({ length: anim.count }, (_, i) => ({ x: 0, y: i * anim.fh, w: anim.fw, h: anim.fh })) : [region], res = newBuf(src.w, src.h, onto === 'layer' ? src.data.slice() : undefined);
    for (const r of rects) { const b = run(r); for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) { const i = (y * b.w + x) * 4, same = b.data[i] === src.data[i] && b.data[i + 1] === src.data[i + 1] && b.data[i + 2] === src.data[i + 2] && b.data[i + 3] === src.data[i + 3]; if (onto === 'layer' ? kind !== 'pattern' || b.data[i + 3] : b.data[i + 3] && (!same || kind === 'pattern')) res.data.set(b.data.subarray(i, i + 4), i); } }
    closeDialog();
    if (onto === 'layer') engine.editBuf(LABEL[kind], path, layer!.buf!, res.data);
    else engine.edit(LABEL[kind], path, (k) => { const top = { ...k, activeId: [...k.layers].reverse().find((l) => !l.parent)!.id }, a = addLayer(top, { name: LABEL[kind], buf: res }); return { layers: a.layers, activeId: a.id, editMask: false }; });
    toast(onto === 'layer' ? 'Calque modifié. Vous pouvez annuler.' : 'Ajouté sur un nouveau calque.', 'ok');
  };
  const pc = (v: number) => `${Math.round(v * 100)} %`, mosaic = kind === 'seam' || kind === 'pattern' ? 2 : 1;
  const verdict = (v: number) => (v > 1.5 ? 'raccord visible' : 'raccord discret');
  return <Dialog title="Atelier de textures" wide footer={<><button type="button" className="btn" onClick={closeDialog}>Annuler</button><button type="button" className="btn pri" onClick={apply}>Appliquer</button></>}>
    <Seg label="Effet" value={kind} onChange={setKind} options={KINDS} />
    <div className="fx"><div className="fxprev"><figure><Zoom b={before} r={region} tile={mosaic} size={150} label="Avant" /><figcaption>Avant · {hist.length} couleurs</figcaption></figure><figure><Zoom b={shown} r={region} tile={mosaic} size={150} label="Après" /><figcaption>Après · {histogram(shown, region).length} couleurs</figcaption></figure></div>
      <div className="fxopts">
        {kind === 'palette' && <><Select label="Palette" value={pal} options={[['auto', 'Couleurs de la texture'], ...(s.palette.length ? [['mine', 'Ma palette'] as [string, string]] : []), ...PALETTES.map(([k], i) => [String(i), k] as [string, string])]} onChange={setPal} />{pal === 'auto' && <Slider label="Couleurs" value={n} min={2} max={32} step={1} fmt={String} onChange={setN} />}<Slider label="Tramage" value={dither} onChange={setDither} /></>}
        {kind === 'replace' && <><div className="row"><span className="grow">Couleur à remplacer</span><input type="color" aria-label="Couleur à remplacer" value={main} onChange={(e) => setFrom(e.target.value)} /></div><div className="pal">{hist.slice(0, 12).map(([c]) => { const h = rgbToHex(...(c.map((v, i) => Math.round(v * (tint?.[i] ?? 1))) as RGB)); return <button key={h} type="button" aria-label={h} title={h} className={h === main ? 'on' : ''} style={{ background: h }} onClick={() => setFrom(h)} />; })}</div><div className="row"><span className="grow">Nouvelle couleur</span><input type="color" aria-label="Nouvelle couleur" value={to} onChange={(e) => setTo(e.target.value)} /></div><Slider label="Couleurs proches" value={tol} max={0.6} fmt={pc} onChange={setTol} /><Toggle label="Garder le relief" hint="Les nuances autour de la couleur sont conservées." on={shade} onChange={setShade} /></>}
        {kind === 'outline' && <><Select label="Position" value={where} options={{ out: 'Autour du dessin', in: 'Sur le bord du dessin' }} onChange={setWhere} /><Toggle label="Coins pleins" on={corners} onChange={setCorners} /><Toggle label="Couleur automatique" hint="Assombrit la couleur voisine, comme les objets du jeu." on={auto} onChange={setAuto} />{histogram(src, region).reduce((t, e) => t + e[1], 0) === region.w * region.h && <p className="note">Cette texture n’a pas de zone transparente : le contour n’a rien à entourer.</p>}</>}
        {kind === 'seam' && <><Select label="Sens" value={axis} options={{ both: 'Les deux', h: 'Gauche et droite', v: 'Haut et bas' }} onChange={setAxis} /><Slider label="Largeur du fondu" value={band} min={1} max={Math.max(2, region.w >> 1)} step={1} fmt={(v) => `${v} px`} onChange={setBand} /><p className="note">Avant : gauche-droite {verdict(sc![0].h)}, haut-bas {verdict(sc![0].v)}.<br />Après : gauche-droite {verdict(sc![1].h)}, haut-bas {verdict(sc![1].v)}.</p></>}
        {kind === 'pattern' && <><Select label="Motif" value={pt} options={PATTERNS} onChange={setPt} /><Slider label="Pas" value={step} min={1} max={Math.max(2, region.w >> 1)} step={1} fmt={(v) => `${v} px`} onChange={setStep} /><Toggle label="Fond transparent" on={clear} onChange={setClear} /><p className="note">Couleurs principale et secondaire.{region.w % (2 * step) !== 0 && pt !== 'grid' && ' Ce pas ne divise pas la taille : le motif ne se raccordera pas.'}</p></>}
        {kind === 'grain' && <Slider label="Force" value={amount} max={0.6} fmt={pc} onChange={setAmount} />}
        {(kind === 'grain' || (kind === 'pattern' && pt === 'noise')) && <button type="button" className="btn" onClick={() => setSeed(seed + 1)}>Autre tirage</button>}
        <Select label="Résultat" value={onto} options={[['new', 'Sur un nouveau calque'], ...(canLayer ? [['layer', `Modifier « ${layer!.name} »`] as ['layer', string]] : [])]} onChange={setOnto} />
        {anim.count > 1 && !s.fullStrip && <Toggle label={`Toutes les images (${anim.count})`} on={all} onChange={setAll} />}{sel && <p className="note">Limité à la sélection.</p>}
      </div></div>
  </Dialog>;
}

/** Avant / après : côte à côte, superposés par un curseur, ou différences seules. */
export function CompareDialog() {
  const path = engine.tex!, now = engine.display(path)!, [orig, setOrig] = useState<Buf | null | undefined>(undefined), [mode, setMode] = useState<'side' | 'swipe' | 'diff'>('side'), [at, setAt] = useState(0.5), ref = useRef<HTMLCanvasElement>(null), t = engine.tintOf(path);
  useEffect(() => { void engine.original(path).then(setOrig); }, [path]);
  const see = (b: Buf) => (t ? tintBuf(b, t) : b), f = engine.frameInfo(path)!, full = (b: Buf): Rect => ({ x: 0, y: Math.min(f.index, Math.max(0, Math.floor(b.h / Math.max(1, (b.h * f.fh) / now.h)) - 1)) * ((b.h * f.fh) / now.h), w: b.w, h: (b.h * f.fh) / now.h });
  const a = useMemo(() => orig && see(orig), [orig]), b = useMemo(() => see(now), [now]), d = orig ? diff(orig, now) : null;
  useEffect(() => {
    if (mode === 'side' || !a || !ref.current) return;
    const c = ref.current, x = c.getContext('2d')!, ra = full(a), rb = full(b), k = Math.min(c.width / rb.w, c.height / rb.h), w = rb.w * k, h = rb.h * k;
    x.clearRect(0, 0, c.width, c.height);
    x.imageSmoothingEnabled = false;
    x.drawImage(bufCanvas(b), 0, rb.y, rb.w, rb.h, 0, 0, w, h);
    if (mode === 'swipe') { x.save(); x.beginPath(); x.rect(0, 0, w * at, h); x.clip(); x.clearRect(0, 0, w, h); x.drawImage(bufCanvas(a), 0, ra.y, ra.w, ra.h, 0, 0, w, h); x.restore(); x.fillStyle = '#38bdf8'; x.fillRect(w * at - 1.5, 0, 3, h); }
    else if (d) { x.fillStyle = 'rgba(12,13,16,.78)'; x.fillRect(0, 0, w, h); for (let y = 0; y < rb.h; y++) for (let i = 0; i < rb.w; i++) if (d.mask[(rb.y + y) * b.w + i]) { x.drawImage(bufCanvas(b), i, rb.y + y, 1, 1, i * k, y * k, k, k); } }
  }, [mode, a, b, at, d]);
  const count = (k: Buf) => histogram(k, full(k)).length;
  return <Dialog title="Comparer avec l’original" wide>
    {orig === undefined ? <p className="note">Chargement…</p> : !orig ? <p>Cette texture n’existe pas dans Minecraft : rien à comparer.</p> : <>
      <Seg label="Mode" value={mode} onChange={setMode} options={[['side', 'Côte à côte'], ['swipe', 'Curseur'], ...(d ? [['diff', 'Différences'] as ['diff', string]] : [])]} />
      {mode === 'side' ? <figure className="cmp"><div><Zoom b={a!} r={full(a!)} size={250} label="Original" /><figcaption>Original</figcaption></div><div><Zoom b={b} r={full(b)} size={250} label="Le vôtre" /><figcaption>Le vôtre</figcaption></div></figure> : <div className="swipe"><canvas ref={ref} width={720} height={720} className="thumb check" />{mode === 'swipe' && <input type="range" aria-label="Limite entre original et modification" min={0} max={1} step={0.005} value={at} style={{ '--p': `${at * 100}%` } as React.CSSProperties} onChange={(e) => setAt(+e.target.value)} />}</div>}
      <dl className="stats"><dt>Taille</dt><dd>{orig.w} × {orig.h} → {now.w} × {now.h}</dd><dt>Couleurs</dt><dd>{count(a!)} → {count(b)}</dd>{d && <><dt>Pixels changés</dt><dd>{d.n} sur {orig.w * orig.h} ({Math.round((d.n / (orig.w * orig.h)) * 100)} %)</dd></>}</dl></>}
  </Dialog>;
}
