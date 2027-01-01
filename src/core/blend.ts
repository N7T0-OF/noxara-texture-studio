export const BLEND_MODES = {
  normal: 'Normal', multiply: 'Produit', screen: 'Superposition', overlay: 'Incrustation', darken: 'Obscurcir',
  lighten: 'Éclaircir', 'color-dodge': 'Densité couleur −', 'color-burn': 'Densité couleur +', 'hard-light': 'Lumière crue',
  'soft-light': 'Lumière tamisée', add: 'Addition', subtract: 'Soustraction', difference: 'Différence', exclusion: 'Exclusion',
  hue: 'Teinte', saturation: 'Saturation', color: 'Couleur', luminosity: 'Luminosité',
} as const;
export type BlendMode = keyof typeof BLEND_MODES;

type Fn = (b: number, s: number) => number;
const SEP: Partial<Record<BlendMode, Fn>> = {
  multiply: (b, s) => b * s,
  screen: (b, s) => b + s - b * s,
  overlay: (b, s) => (b <= 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s)),
  darken: Math.min,
  lighten: Math.max,
  'color-dodge': (b, s) => (b === 0 ? 0 : s >= 1 ? 1 : Math.min(1, b / (1 - s))),
  'color-burn': (b, s) => (b >= 1 ? 1 : s <= 0 ? 0 : 1 - Math.min(1, (1 - b) / s)),
  'hard-light': (b, s) => (s <= 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s)),
  'soft-light': (b, s) => {
    if (s <= 0.5) return b - (1 - 2 * s) * b * (1 - b);
    return b + (2 * s - 1) * ((b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b)) - b);
  },
  add: (b, s) => Math.min(1, b + s),
  subtract: (b, s) => Math.max(0, b - s),
  difference: (b, s) => Math.abs(b - s),
  exclusion: (b, s) => b + s - 2 * b * s,
};
type V3 = [number, number, number];
const lum = (c: V3) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
const sat = (c: V3) => Math.max(...c) - Math.min(...c);
function setLum(c: V3, l: number): V3 {
  const d = l - lum(c);
  const o: V3 = [c[0] + d, c[1] + d, c[2] + d];
  const L = lum(o), n = Math.min(...o), x = Math.max(...o);
  return o.map((v) => {
    if (n < 0) v = L + ((v - L) * L) / (L - n);
    if (x > 1) v = L + ((v - L) * (1 - L)) / (x - L);
    return v;
  }) as V3;
}
function setSat(c: V3, s: number): V3 {
  const n = Math.min(...c), d = Math.max(...c) - n;
  return d ? (c.map((v) => ((v - n) * s) / d) as V3) : [0, 0, 0];
}
const NONSEP: Partial<Record<BlendMode, (b: V3, s: V3) => V3>> = {
  hue: (b, s) => setLum(setSat(s, sat(b)), lum(b)),
  saturation: (b, s) => setLum(setSat(b, sat(s)), lum(b)),
  color: (b, s) => setLum(s, lum(b)),
  luminosity: (b, s) => setLum(b, lum(s)),
};

/** Fusionne un pixel source (alpha `sa` de 0 à 1) sur `acc`, en place. Alpha non prémultiplié. */
export function blendPixel(acc: Uint8ClampedArray, i: number, sr: number, sg: number, sb: number, sa: number, mode: BlendMode) {
  const ab = acc[i + 3] / 255;
  if (ab === 0) {
    // Fond vide : copie exacte, y compris la couleur cachée sous un alpha nul.
    if (sa > 0 || (!acc[i] && !acc[i + 1] && !acc[i + 2])) { acc[i] = sr; acc[i + 1] = sg; acc[i + 2] = sb; acc[i + 3] = sa * 255; }
    return;
  }
  if (sa <= 0) return;
  let r = sr, g = sg, b = sb;
  if (mode !== 'normal') {
    const f = SEP[mode];
    let m: V3;
    if (f) m = [f(acc[i] / 255, sr / 255), f(acc[i + 1] / 255, sg / 255), f(acc[i + 2] / 255, sb / 255)];
    else m = NONSEP[mode]!([acc[i] / 255, acc[i + 1] / 255, acc[i + 2] / 255], [sr / 255, sg / 255, sb / 255]);
    r = (1 - ab) * sr + ab * m[0] * 255; g = (1 - ab) * sg + ab * m[1] * 255; b = (1 - ab) * sb + ab * m[2] * 255;
  }
  const ao = sa + ab * (1 - sa), k = sa / ao;
  acc[i] = r * k + acc[i] * (1 - k);
  acc[i + 1] = g * k + acc[i + 1] * (1 - k);
  acc[i + 2] = b * k + acc[i + 2] * (1 - k);
  acc[i + 3] = ao * 255;
}
