import { add, mapQuad, rotate, sub, type Quad, type V3 } from './model';

/* Géométries des entités courantes, en coordonnées Java (y vers le bas, sol à y = 24). */
interface Cube { uv: [number, number]; at: V3; s: V3; inf?: number; mir?: boolean }
interface Part { name: string; pivot?: V3; rot?: V3; cubes: Cube[]; overlay?: boolean; minH?: number }
interface Template { tw: number; parts: Part[]; flip?: false }
const C = (u: number, v: number, x: number, y: number, z: number, w: number, h: number, d: number, inf = 0, mir = false): Cube => ({ uv: [u, v], at: [x, y, z], s: [w, h, d], inf, mir });
const P = (name: string, pivot: V3, cubes: Cube[], rot?: V3, overlay?: boolean): Part => ({ name, pivot, cubes, rot, overlay });
const H = Math.PI / 2, Q = Math.PI / 4;
const legs4 = (w: number, h: number, pv: V3[], uv: [number, number] = [0, 16], mirrorLeft = false): Part[] =>
  pv.map((p, i) => P(['Patte arrière droite', 'Patte arrière gauche', 'Patte avant droite', 'Patte avant gauche'][i], p, [C(uv[0], uv[1], -w / 2, 0, -w / 2, w, h, w, 0, mirrorLeft && i % 2 === 1)]));

const player = (slim: boolean): Template => {
  const w = slim ? 3 : 4, rx = slim ? -2 : -3;
  const limbs: [string, V3, number, number, number, number, number, number][] = [
    ['Bras droit', [-5, 2, 0], 40, 16, 40, 32, rx, w], ['Bras gauche', [5, 2, 0], 32, 48, 48, 48, -1, w],
    ['Jambe droite', [-1.9, 12, 0], 0, 16, 0, 32, -2, 4], ['Jambe gauche', [1.9, 12, 0], 16, 48, 0, 48, -2, 4]];
  return { tw: 64, parts: [
    P('Tête', [0, 0, 0], [C(0, 0, -4, -8, -4, 8, 8, 8)]), P('Corps', [0, 0, 0], [C(16, 16, -4, 0, -2, 8, 12, 4)]),
    ...limbs.map(([n, p, u, v, , , x, W], i) => P(n, p, [C(u, v, x, i < 2 ? -2 : 0, -2, W, 12, 4)])),
    P('Coiffe', [0, 0, 0], [C(32, 0, -4, -8, -4, 8, 8, 8, 0.5)], undefined, true), P('Veste', [0, 0, 0], [C(16, 32, -4, 0, -2, 8, 12, 4, 0.25)], undefined, true),
    ...limbs.map(([n, p, , , u, v, x, W], i) => P(`${n} (couche externe)`, p, [C(u, v, x, i < 2 ? -2 : 0, -2, W, 12, 4, 0.25)], undefined, true)),
  ] };
};
const humanoid = (o: { thin?: boolean; split?: boolean; hat?: number } = {}): Template => {
  const w = o.thin ? 2 : 4, a = o.thin ? -1 : -3;
  return { tw: 64, parts: [
    P('Tête', [0, 0, 0], [C(0, 0, -4, -8, -4, 8, 8, 8)]), P('Corps', [0, 0, 0], [C(16, 16, -4, 0, -2, 8, 12, 4)]),
    P('Bras droit', [-5, 2, 0], [C(40, 16, a, -2, -w / 2, w, 12, w)]), P('Bras gauche', [5, 2, 0], [o.split ? C(32, 48, -1, -2, -2, 4, 12, 4) : C(40, 16, -1, -2, -w / 2, w, 12, w, 0, true)]),
    P('Jambe droite', [o.thin ? -2 : -1.9, 12, 0], [C(0, 16, -w / 2, 0, -w / 2, w, 12, w)]), P('Jambe gauche', [o.thin ? 2 : 1.9, 12, 0], [o.split ? C(16, 48, -2, 0, -2, 4, 12, 4) : C(0, 16, -w / 2, 0, -w / 2, w, 12, w, 0, true)]),
    P('Coiffe', [0, 0, 0], [C(32, 0, -4, -8, -4, 8, 8, 8, o.hat ?? 0.5)], undefined, true),
  ] };
};
const armor = (legs: boolean): Template => ({ tw: 64, parts: legs
  ? [P('Ceinture', [0, 0, 0], [C(16, 16, -4, 0, -2, 8, 12, 4, 0.5)]), P('Jambe droite', [-1.9, 12, 0], [C(0, 16, -2, 0, -2, 4, 12, 4, 0.5)]), P('Jambe gauche', [1.9, 12, 0], [C(0, 16, -2, 0, -2, 4, 12, 4, 0.5, true)])]
  : [P('Casque', [0, 0, 0], [C(0, 0, -4, -8, -4, 8, 8, 8, 1)]), P('Plastron', [0, 0, 0], [C(16, 16, -4, 0, -2, 8, 12, 4, 1)]), P('Bras droit', [-5, 2, 0], [C(40, 16, -3, -2, -2, 4, 12, 4, 1)]), P('Bras gauche', [5, 2, 0], [C(40, 16, -1, -2, -2, 4, 12, 4, 1, true)]), P('Botte droite', [-1.9, 12, 0], [C(0, 16, -2, 0, -2, 4, 12, 4, 1)]), P('Botte gauche', [1.9, 12, 0], [C(0, 16, -2, 0, -2, 4, 12, 4, 1, true)])] });
const spiderLegs = (): Part[] => ([[2, Q, -Q], [1, Math.PI / 8, -0.58119464], [0, -Math.PI / 8, -0.58119464], [-1, -Q, -Q]] as const).flatMap(([z, ry, rz], i) => [
  P(`Patte droite ${i + 1}`, [-4, 15, z], [C(18, 0, -15, -1, -1, 16, 2, 2)], [0, ry, rz]), P(`Patte gauche ${i + 1}`, [4, 15, z], [C(18, 0, -1, -1, -1, 16, 2, 2, 0, true)], [0, -ry, -rz])]);

const T: Record<string, () => Template> = {
  player: () => player(false),
  slim: () => player(true),
  zombie: () => humanoid(),
  drowned: () => humanoid({ split: true }),
  skeleton: () => humanoid({ thin: true }),
  armor: () => armor(false),
  leggings: () => armor(true),
  enderman: () => ({ tw: 64, parts: [
    P('Tête', [0, -13, 0], [C(0, 0, -4, -8, -4, 8, 8, 8)]), P('Mâchoire', [0, -13, 0], [C(0, 16, -4, -8, -4, 8, 8, 8, -0.5)]), P('Corps', [0, -14, 0], [C(32, 16, -4, 0, -2, 8, 12, 4)]),
    P('Bras droit', [-5, -12, 0], [C(56, 0, -1, -2, -1, 2, 30, 2)]), P('Bras gauche', [5, -12, 0], [C(56, 0, -1, -2, -1, 2, 30, 2, 0, true)]),
    P('Jambe droite', [-2, -5, 0], [C(56, 0, -1, 0, -1, 2, 30, 2)]), P('Jambe gauche', [2, -5, 0], [C(56, 0, -1, 0, -1, 2, 30, 2, 0, true)])] }),
  creeper: () => ({ tw: 64, parts: [P('Tête', [0, 6, 0], [C(0, 0, -4, -8, -4, 8, 8, 8)]), P('Corps', [0, 6, 0], [C(16, 16, -4, 0, -2, 8, 12, 4)]), ...legs4(4, 6, [[-2, 18, 4], [2, 18, 4], [-2, 18, -4], [2, 18, -4]])] }),
  pig: () => ({ tw: 64, parts: [P('Tête', [0, 12, -6], [C(0, 0, -4, -4, -8, 8, 8, 8), C(16, 16, -2, 0, -9, 4, 3, 1)]), P('Corps', [0, 11, 2], [C(28, 8, -5, -10, -7, 10, 16, 8)], [H, 0, 0]), ...legs4(4, 6, [[-3, 18, 7], [3, 18, 7], [-3, 18, -5], [3, 18, -5]])] }),
  cow: () => ({ tw: 64, parts: [
    P('Tête', [0, 4, -8], [C(0, 0, -4, -4, -6, 8, 8, 6)]), { ...P('Museau', [0, 4, -8], [C(1, 33, -3, 1, -7, 6, 3, 1)]), minH: 64 }, P('Cornes', [0, 4, -8], [C(22, 0, -5, -5, -4, 1, 3, 1), C(22, 0, 4, -5, -4, 1, 3, 1)]),
    P('Corps', [0, 5, 2], [C(18, 4, -6, -10, -7, 12, 18, 10), C(52, 0, -2, 2, -8, 4, 6, 1)], [H, 0, 0]), ...legs4(4, 12, [[-4, 12, 7], [4, 12, 7], [-4, 12, -6], [4, 12, -6]], [0, 16], true)] }),
  chicken: () => ({ tw: 64, parts: [
    P('Tête', [0, 15, -4], [C(0, 0, -2, -6, -2, 4, 6, 3)]), P('Bec', [0, 15, -4], [C(14, 0, -2, -4, -4, 4, 2, 2)]), P('Barbillon', [0, 15, -4], [C(14, 4, -1, -2, -3, 2, 2, 2)]), P('Corps', [0, 16, 0], [C(0, 9, -3, -4, -3, 6, 8, 6)], [H, 0, 0]),
    P('Patte droite', [-2, 19, 1], [C(26, 0, -1, 0, -3, 3, 5, 3)]), P('Patte gauche', [1, 19, 1], [C(26, 0, -1, 0, -3, 3, 5, 3)]), P('Aile droite', [-4, 13, 0], [C(24, 13, 0, 0, -3, 1, 4, 6)]), P('Aile gauche', [4, 13, 0], [C(24, 13, -1, 0, -3, 1, 4, 6)])] }),
  sheep: () => ({ tw: 64, parts: [P('Tête', [0, 6, -8], [C(0, 0, -3, -4, -6, 6, 6, 8)]), P('Corps', [0, 5, 2], [C(28, 8, -4, -10, -7, 8, 16, 6)], [H, 0, 0]), ...legs4(4, 12, [[-3, 12, 7], [3, 12, 7], [-3, 12, -5], [3, 12, -5]])] }),
  wool: () => ({ tw: 64, parts: [P('Tête', [0, 6, -8], [C(0, 0, -3, -4, -4, 6, 6, 6, 0.6)]), P('Corps', [0, 5, 2], [C(28, 8, -4, -10, -7, 8, 16, 6, 1.75)], [H, 0, 0]), ...([[-3, 12, 7], [3, 12, 7], [-3, 12, -5], [3, 12, -5]] as V3[]).map((p, i) => P(`Patte ${i + 1}`, p, [C(0, 16, -2, 0, -2, 4, 6, 4, 0.5)]))] }),
  spider: () => ({ tw: 64, parts: [P('Tête', [0, 15, -3], [C(32, 4, -4, -4, -8, 8, 8, 8)]), P('Thorax', [0, 15, 0], [C(0, 0, -3, -3, -3, 6, 6, 6)]), P('Abdomen', [0, 15, 9], [C(0, 12, -5, -4, -6, 10, 8, 12)]), ...spiderLegs()] }),
  slime: () => ({ tw: 64, parts: [P('Noyau', [0, 0, 0], [C(0, 16, -3, 17, -3, 6, 6, 6)]), P('Œil droit', [0, 0, 0], [C(32, 0, -3.25, 18, -3.5, 2, 2, 2)]), P('Œil gauche', [0, 0, 0], [C(32, 4, 1.25, 18, -3.5, 2, 2, 2)]), P('Bouche', [0, 0, 0], [C(32, 8, 0, 21, -3.5, 1, 1, 1)]), P('Gelée', [0, 0, 0], [C(0, 0, -4, 16, -4, 8, 8, 8)])] }),
  wolf: () => ({ tw: 64, parts: [
    P('Tête', [-1, 13.5, -7], [C(0, 0, -2, -3, -2, 6, 6, 4), C(16, 14, -2, -5, 0, 2, 2, 1), C(16, 14, 2, -5, 0, 2, 2, 1), C(0, 10, -0.5, 0, -5, 3, 3, 4)]), P('Corps', [0, 14, 2], [C(18, 14, -3, -2, -3, 6, 9, 6)], [H, 0, 0]), P('Crinière', [-1, 14, -3], [C(21, 0, -3, -3, -3, 8, 6, 7)], [H, 0, 0]),
    ...([[-2.5, 16, 7], [0.5, 16, 7], [-2.5, 16, -4], [0.5, 16, -4]] as V3[]).map((p, i) => P(`Patte ${i + 1}`, p, [C(0, 18, 0, 0, -1, 2, 8, 2)])), P('Queue', [-1, 12, 8], [C(9, 18, 0, 0, -1, 2, 8, 2)], [Math.PI / 5, 0, 0])] }),
  villager: () => ({ tw: 64, parts: [
    P('Tête', [0, 0, 0], [C(0, 0, -4, -10, -4, 8, 10, 8)]), P('Nez', [0, -2, 0], [C(24, 0, -1, -1, -6, 2, 4, 2)]), P('Corps', [0, 0, 0], [C(16, 20, -4, 0, -3, 8, 12, 6)]), P('Bras', [0, 3, -1], [C(44, 22, -8, -2, -2, 4, 8, 4), C(44, 22, 4, -2, -2, 4, 8, 4, 0, true), C(40, 38, -4, 2, -2, 8, 4, 4)], [-0.75, 0, 0]),
    P('Jambe droite', [-2, 12, 0], [C(0, 22, -2, 0, -2, 4, 12, 4)]), P('Jambe gauche', [2, 12, 0], [C(0, 22, -2, 0, -2, 4, 12, 4, 0, true)]), P('Coiffe', [0, 0, 0], [C(32, 0, -4, -10, -4, 8, 10, 8, 0.51)], undefined, true), P('Robe', [0, 0, 0], [C(0, 38, -4, 0, -3, 8, 20, 6, 0.5)], undefined, true)] }),
  golem: () => ({ tw: 128, parts: [
    P('Tête', [0, -7, -2], [C(0, 0, -4, -12, -5.5, 8, 10, 8), C(24, 0, -1, -5, -7.5, 2, 4, 2)]), P('Corps', [0, -7, 0], [C(0, 40, -9, -2, -6, 18, 12, 11), C(0, 70, -4.5, 10, -3, 9, 5, 6, 0.5)]), P('Bras droit', [0, -7, 0], [C(60, 21, -13, -2.5, -3, 4, 30, 6)]), P('Bras gauche', [0, -7, 0], [C(60, 58, 9, -2.5, -3, 4, 30, 6)]),
    P('Jambe droite', [-4, 11, 0], [C(37, 0, -3.5, -3, -3, 6, 16, 5)]), P('Jambe gauche', [5, 11, 0], [C(60, 0, -3.5, -3, -3, 6, 16, 5, 0, true)])] }),
  chest: () => ({ tw: 64, flip: false, parts: [P('Base', [0, 0, 0], [C(0, 19, 1, 0, 1, 14, 10, 14)]), P('Couvercle', [0, 9, 1], [C(0, 0, 1, 0, 0, 14, 5, 14)]), P('Serrure', [0, 9, 1], [C(0, 0, 7, -2, 14, 2, 4, 1)])] }),
};
const RULES: [RegExp, string][] = [
  [/entity\/player\/wide\//, 'player'], [/entity\/player\/slim\//, 'slim'],
  [/entity\/zombie\/drowned\.png/, 'drowned'], [/entity\/(zombie\/(zombie|husk)|giant\/)/, 'zombie'],
  [/entity\/skeleton\/(skeleton|stray|wither_skeleton|bogged|parched)\.png/, 'skeleton'],
  [/entity\/enderman\//, 'enderman'], [/entity\/creeper\/creeper\.png/, 'creeper'], [/entity\/pig\/(pig|(temperate|cold|warm)_pig|pig_(temperate|cold|warm))\.png/, 'pig'],
  [/entity\/cow\/(cow|(temperate|warm)_cow|cow_(temperate|warm)|(red|brown)_mooshroom|mooshroom_(red|brown))\.png/, 'cow'],
  [/entity\/(chicken|chicken\/(chicken|(temperate|warm)_chicken|chicken_(temperate|warm)))\.png/, 'chicken'],
  [/entity\/sheep\/(sheep_fur|sheep_wool)\.png/, 'wool'], [/entity\/sheep\/sheep\.png/, 'sheep'],
  [/entity\/spider\/(spider|cave_spider)\.png/, 'spider'], [/entity\/slime\/slime\.png/, 'slime'],
  [/entity\/wolf\/wolf(_\w+)?\.png/, 'wolf'], [/entity\/villager\/villager\.png|entity\/wandering_trader\.png/, 'villager'],
  [/entity\/iron_golem\/iron_golem\.png/, 'golem'],
  [/entity\/chest\/(normal|trapped|christmas|ender|copper(_(exposed|weathered|oxidized))?)\.png/, 'chest'],
  [/(models\/armor\/\w+_layer_1|equipment\/humanoid\/\w+)(_overlay)?\.png/, 'armor'], [/(models\/armor\/\w+_layer_2|equipment\/humanoid_leggings\/\w+)(_overlay)?\.png/, 'leggings'],
];
export const entityTemplate = (path: string): string | null => (/baby|collar/.test(path) ? null : RULES.find(([r]) => r.test(path))?.[1] ?? null);

function cubeQuads(c: Cube, tw: number, th: number, tex: string, part: string, overlay?: boolean): Quad[] {
  const g = c.inf ?? 0, [w, h, d] = c.s, [u, v] = c.uv;
  let x1 = c.at[0] - g, x2 = c.at[0] + w + g;
  const y1 = c.at[1] - g, y2 = c.at[1] + h + g, z1 = c.at[2] - g, z2 = c.at[2] + d + g;
  if (c.mir) [x1, x2] = [x2, x1];
  const A: V3 = [x1, y1, z1], B: V3 = [x2, y1, z1], D: V3 = [x1, y2, z1], E: V3 = [x1, y1, z2], F: V3 = [x2, y1, z2], I: V3 = [x1, y2, z2];
  const mk = (o: V3, pu: V3, pv: V3, u0: number, v0: number, u1: number, v1: number, side: string): Quad => ({
    o, eu: sub(pu, o), ev: sub(pv, o), uv: [u0 / tw, v0 / th, u1 / tw, v1 / th], tex, n: [0, 0, 0], tint: -1, shade: 1, dir: null, part: `${part} · ${side}`, overlay,
  });
  const x = u + d, y = x + w;
  return [
    mk(E, F, A, x, v, y, v + d, 'dessus'), mk(D, [x2, y2, z1], I, y, v + d, y + w, v, 'dessous'),
    mk(E, A, I, u, v + d, x, v + d + h, 'droite'), mk(A, B, D, x, v + d, y, v + d + h, 'avant'),
    mk(B, F, [x2, y2, z1], y, v + d, y + d, v + d + h, 'gauche'), mk(F, E, [x2, y2, z2], y + d, v + d, y + d + w, v + d + h, 'arrière'),
  ].filter((q) => q.eu.some((k) => k) && q.ev.some((k) => k));
}
export function entityQuads(path: string, w: number, h: number): Quad[] | null {
  const name = entityTemplate(path);
  if (!name) return null;
  const t = T[name](), th = (t.tw * h) / w;
  if (th < 32) return null;
  const out: Quad[] = [];
  for (const p of t.parts) {
    if (p.minH && th < p.minH) continue;
    for (const c of p.cubes) {
      const qs = cubeQuads(c, t.tw, th, path, p.name, p.overlay);
      const ctr: V3 = [c.at[0] + c.s[0] / 2, c.at[1] + c.s[1] / 2, c.at[2] + c.s[2] / 2];
      for (let q of qs) {
        // Normale : du centre du cube vers la face, avant toute rotation.
        const mid = sub(add(q.o, [(q.eu[0] + q.ev[0]) / 2, (q.eu[1] + q.ev[1]) / 2, (q.eu[2] + q.ev[2]) / 2]), ctr);
        const ax = [0, 1, 2].find((i) => !q.eu[i] && !q.ev[i])!;
        q.n = [0, 0, 0];
        q.n[ax] = Math.sign(mid[ax]);
        if (p.rot) q = mapQuad(q, (k) => { let r = k; for (const a of [0, 1, 2] as const) r = rotate(r, a, p.rot![a]); return r; });
        q = mapQuad(q, (k) => add(k, p.pivot ?? [0, 0, 0]));
        if (t.flip !== false) q = mapQuad(q, (k) => [8 - k[0], 24 - k[1], 8 + k[2]]);
        q.shade = Math.min(1, q.n[0] ** 2 * 0.72 + q.n[1] ** 2 * (q.n[1] > 0 ? 1 : 0.55) + q.n[2] ** 2 * 0.88);
        out.push(q);
      }
    }
  }
  return out;
}
