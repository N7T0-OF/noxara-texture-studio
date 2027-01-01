export interface BrushTip { w: number; h: number; /** alpha 0-255 en base64 */ data: string }
export interface Brush {
  id: string;
  name: string;
  /** pixel : bords nets ; round : lissé ; tip : empreinte image. */
  kind: 'pixel' | 'round' | 'tip';
  square?: boolean;
  size: number;
  opacity: number;
  hardness: number;
  /** Fraction du diamètre entre deux empreintes. */
  spacing: number;
  /** < 1 : la peinture s'accumule tant que le trait repasse (aérographe). */
  flow: number;
  buildUp: boolean;
  grain: 'none' | 'noise' | 'dither' | 'canvas';
  grainAmount: number;
  pressureSize: boolean;
  pressureOpacity: boolean;
  scatter: number;
  smoothing: number;
  angle: number;
  tip?: BrushTip;
  builtin?: boolean;
}
const B = (id: string, name: string, p: Partial<Brush>): Brush => ({
  id, name, kind: 'round', size: 4, opacity: 1, hardness: 1, spacing: 0.15, flow: 1, buildUp: false, grain: 'none', grainAmount: 0.6,
  pressureSize: false, pressureOpacity: false, scatter: 0, smoothing: 0, angle: 0, builtin: true, ...p,
});
export const DEFAULT_BRUSHES: Brush[] = [
  B('pixel', 'Crayon pixel', { kind: 'pixel', square: true, size: 1, spacing: 0.25 }),
  B('pixel-round', 'Pixel rond', { kind: 'pixel', size: 3, spacing: 0.2 }),
  B('classic', 'Pinceau classique', { size: 4, hardness: 0.85, pressureSize: true, smoothing: 0.2 }),
  B('ink', 'Encrage technique', { size: 2, hardness: 1, spacing: 0.1, pressureSize: true, smoothing: 0.4 }),
  B('sketch', 'Esquisse crayon', { size: 2, hardness: 0.7, grain: 'noise', grainAmount: 0.8, pressureOpacity: true, smoothing: 0.1 }),
  B('acrylic', 'Peinture acrylique', { size: 8, hardness: 0.85, grain: 'canvas', grainAmount: 0.35, flow: 0.7, buildUp: true, pressureSize: true }),
  B('glow', 'Halo lumineux', { size: 12, hardness: 0, spacing: 0.1, flow: 0.25, buildUp: true }),
  B('soft', 'Pinceau doux', { size: 8, hardness: 0.1, spacing: 0.1, pressureOpacity: true, smoothing: 0.2 }),
  B('airbrush', 'Aérographe', { size: 10, hardness: 0, spacing: 0.12, flow: 0.08, buildUp: true, pressureOpacity: true }),
  B('textured', 'Pinceau texturé', { size: 6, hardness: 0.6, grain: 'noise', grainAmount: 0.75, pressureSize: true }),
  B('stone', 'Grain de pierre', { kind: 'pixel', size: 6, grain: 'noise', grainAmount: 0.85, spacing: 0.3, scatter: 0.3 }),
  B('dither', 'Tramage 50 %', { kind: 'pixel', square: true, size: 4, grain: 'dither', grainAmount: 1 }),
  B('canvas', 'Toile tissée', { size: 7, hardness: 0.7, grain: 'canvas', grainAmount: 0.7 }),
  B('spray', 'Éclaboussures', { kind: 'pixel', size: 1, spacing: 1, scatter: 6, square: true }),
];

export const hash2 = (x: number, y: number, s = 0) => {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const tipCache = new Map<string, Uint8Array>();
function tipAlpha(t: BrushTip) {
  let a = tipCache.get(t.data);
  if (!a) { const s = atob(t.data); a = Uint8Array.from(s, (c) => c.charCodeAt(0)); tipCache.set(t.data, a); }
  return a;
}
/**
 * Couverture (0-1) d'un texel à la distance (u, v) du centre, rayon r, en texels.
 * La même fonction sert en 2D et en 3D : en 3D, (u, v) est déplié autour des arêtes.
 */
export function coverage(b: Brush, u: number, v: number, r: number, tx: number, ty: number): number {
  let c: number;
  if (b.kind === 'pixel') {
    c = b.square ? (Math.abs(u) < r && Math.abs(v) < r ? 1 : 0) : u * u + v * v < (r + 0.1) * (r + 0.1) - (r > 1 ? 0.3 : 0) ? 1 : 0;
  } else if (b.kind === 'tip' && b.tip) {
    const k = (b.angle * Math.PI) / 180, cs = Math.cos(k), sn = Math.sin(k);
    const s = ((u * cs + v * sn) / (2 * r) + 0.5) * b.tip.w - 0.5, t = ((v * cs - u * sn) / (2 * r) + 0.5) * b.tip.h - 0.5;
    const a = tipAlpha(b.tip), x0 = Math.floor(s), y0 = Math.floor(t);
    const g = (x: number, y: number) => (x < 0 || y < 0 || x >= b.tip!.w || y >= b.tip!.h ? 0 : a[y * b.tip!.w + x] / 255);
    const fx = s - x0, fy = t - y0;
    c = (g(x0, y0) * (1 - fx) + g(x0 + 1, y0) * fx) * (1 - fy) + (g(x0, y0 + 1) * (1 - fx) + g(x0 + 1, y0 + 1) * fx) * fy;
  } else {
    const edge = Math.max(1, r * (1 - b.hardness) + 0.5);
    const t = Math.min(1, Math.max(0, (r + 0.5 - Math.hypot(u, v)) / edge));
    c = b.hardness > 0.98 ? t : t * t * (3 - 2 * t);
  }
  if (!c) return 0;
  if (b.grain === 'noise') c *= hash2(tx, ty) < b.grainAmount ? 1 - hash2(ty, tx, 7) * b.grainAmount * 0.5 : 0;
  else if (b.grain === 'dither') c *= (tx + ty) & 1 ? 1 - b.grainAmount : 1;
  else if (b.grain === 'canvas') c *= 1 - b.grainAmount * (0.5 + 0.5 * Math.sin(tx * 1.9) * Math.cos(ty * 1.9));
  return c;
}
export const dabRadius = (b: Brush, pressure: number) => Math.max(0.5, (b.size / 2) * (b.pressureSize ? Math.max(0.1, pressure) : 1));
export const dabStrength = (b: Brush, pressure: number) => b.flow * (b.pressureOpacity ? pressure : 1);
export const dabStep = (b: Brush, r: number) => Math.max(b.kind === 'pixel' ? 0.34 : 0.25, r * 2 * b.spacing);
/** Centre aligné sur la grille pour les pinceaux pixel : taille impaire → centre, paire → coin. */
export const snapCenter = (b: Brush, c: number, r: number) => (b.kind !== 'pixel' ? c : Math.round(r * 2) % 2 ? Math.floor(c) + 0.5 : Math.round(c));

export function parseBrushes(json: string): Brush[] {
  const d = JSON.parse(json);
  const list: unknown[] = Array.isArray(d) ? d : d.brushes ?? [d];
  const num = (v: unknown, lo: number, hi: number, def: number) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def);
  return list.filter((b): b is Partial<Brush> => !!b && typeof b === 'object' && typeof (b as Brush).name === 'string').map((b) => ({
    ...B('', String(b.name).slice(0, 60), {}), builtin: false,
    id: 'b' + Math.random().toString(36).slice(2), kind: b.kind === 'pixel' || (b.kind === 'tip' && b.tip) ? b.kind! : 'round', square: !!b.square,
    size: num(b.size, 1, 512, 4), opacity: num(b.opacity, 0, 1, 1), hardness: num(b.hardness, 0, 1, 1), spacing: num(b.spacing, 0.05, 4, 0.15),
    flow: num(b.flow, 0.01, 1, 1), buildUp: !!b.buildUp, grain: (['noise', 'dither', 'canvas'] as const).find((g) => g === b.grain) ?? 'none',
    grainAmount: num(b.grainAmount, 0, 1, 0.6), pressureSize: !!b.pressureSize, pressureOpacity: !!b.pressureOpacity, scatter: num(b.scatter, 0, 32, 0),
    smoothing: num(b.smoothing, 0, 0.95, 0), angle: num(b.angle, -360, 360, 0),
    tip: b.tip && typeof b.tip.data === 'string' && b.tip.w > 0 && b.tip.h > 0 ? { w: b.tip.w | 0, h: b.tip.h | 0, data: b.tip.data } : undefined,
  }));
}
