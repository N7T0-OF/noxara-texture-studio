import { zipSync } from 'fflate';
import { encodePNG } from '../src/core/png';
import { newBuf, type RGBA } from '../src/core/pixels';

/** Mini « client Minecraft » entièrement inventé : même structure, aucun contenu de Mojang. */
const e = (s: unknown) => new TextEncoder().encode(typeof s === 'string' ? s : JSON.stringify(s));
export function tex(w: number, h: number, f: (x: number, y: number) => RGBA) {
  const b = newBuf(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) b.data.set(f(x, y), (y * w + x) * 4);
  return encodePNG(b);
}
const noise = (r: number, g: number, b: number) => (x: number, y: number): RGBA => { const k = ((x * 7 + y * 13) % 5) * 6; return [r + k, g + k, b + k, 255]; };
const T = 'assets/minecraft/textures', M = 'assets/minecraft/models', S = 'assets/minecraft/blockstates';
const face = (t: string, extra = {}) => ({ texture: t, ...extra });
const DIRS = ['up', 'down', 'north', 'south', 'east', 'west'];
export function fakeFiles(version: object = { id: '1.21.1', name: '1.21.1', pack_version: { resource: 34, data: 48 } }): Record<string, Uint8Array> {
  const f: Record<string, Uint8Array> = {
    'version.json': e(version),
    'net/minecraft/Main.class': e('ignored'),
    'assets/minecraft/lang/en_us.json': e({ 'block.minecraft.dirt': 'Dirt', 'block.minecraft.grass_block': 'Grass Block', 'block.minecraft.stone': 'Stone', 'block.minecraft.oak_fence': 'Oak Fence', 'block.minecraft.magma_block': 'Magma Block', 'item.minecraft.diamond_sword': 'Diamond Sword', 'item.minecraft.apple': 'Apple' }),
    [`${M}/block/block.json`]: e({ display: {} }),
    [`${M}/block/cube.json`]: e({ parent: 'block/block', elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces: Object.fromEntries(DIRS.map((d) => [d, face('#' + d)])) }] }),
    [`${M}/block/cube_all.json`]: e({ parent: 'block/cube', textures: { particle: '#all', ...Object.fromEntries(DIRS.map((d) => [d, '#all'])) } }),
    [`${M}/item/generated.json`]: e({ parent: 'builtin/generated' }),
    [`${M}/item/handheld.json`]: e({ parent: 'item/generated' }),
    [`${M}/item/diamond_sword.json`]: e({ parent: 'minecraft:item/handheld', textures: { layer0: 'minecraft:item/diamond_sword' } }),
    [`${M}/item/apple.json`]: e({ parent: 'minecraft:item/generated', textures: { layer0: 'minecraft:item/apple' } }),
    [`${M}/item/dirt.json`]: e({ parent: 'minecraft:block/dirt' }),
    [`${M}/block/grass_block.json`]: e({ parent: 'block/block', textures: { top: 'block/grass_block_top', bottom: 'block/dirt', side: 'block/grass_block_side', overlay: 'block/grass_block_side_overlay' }, elements: [
      { from: [0, 0, 0], to: [16, 16, 16], faces: { up: face('#top', { tintindex: 0 }), down: face('#bottom'), north: face('#side'), south: face('#side'), east: face('#side'), west: face('#side') } },
      { from: [0, 0, 0], to: [16, 16, 16], faces: Object.fromEntries(['north', 'south', 'east', 'west'].map((d) => [d, face('#overlay', { tintindex: 0 })])) }] }),
    [`${S}/grass_block.json`]: e({ variants: { 'snowy=false': { model: 'minecraft:block/grass_block' }, 'snowy=true': { model: 'minecraft:block/dirt' } } }),
    [`${M}/block/oak_fence_post.json`]: e({ textures: { texture: 'block/stone' }, elements: [{ from: [6, 0, 6], to: [10, 16, 10], faces: Object.fromEntries(DIRS.map((d) => [d, face('#texture')])) }] }),
    [`${M}/block/oak_fence_side.json`]: e({ textures: { texture: 'block/stone' }, elements: [{ from: [7, 12, 0], to: [9, 15, 9], faces: Object.fromEntries(DIRS.map((d) => [d, face('#texture')])) }] }),
    [`${S}/oak_fence.json`]: e({ multipart: [{ apply: { model: 'minecraft:block/oak_fence_post' } }, { when: { north: 'true' }, apply: { model: 'minecraft:block/oak_fence_side', uvlock: true } }, { when: { east: 'true' }, apply: { model: 'minecraft:block/oak_fence_side', y: 90, uvlock: true } }] }),
    [`${T}/block/magma.png.mcmeta`]: e({ animation: { frametime: 4, interpolate: true } }),
    [`${T}/block/grass_block_top.png`]: tex(16, 16, noise(140, 140, 140)),
    [`${T}/block/grass_block_side.png`]: tex(16, 16, noise(120, 85, 60)),
    [`${T}/block/grass_block_side_overlay.png`]: tex(16, 16, (_x, y) => [150, 150, 150, y < 3 ? 255 : 0]),
    [`${T}/block/dirt.png`]: tex(16, 16, noise(120, 85, 60)),
    [`${T}/block/stone.png`]: tex(16, 16, noise(120, 120, 120)),
    [`${T}/block/magma.png`]: tex(16, 48, (x, y) => [150 + Math.floor(y / 16) * 40, 40, x * 2, 255]),
    [`${T}/item/diamond_sword.png`]: tex(16, 16, (x, y) => [60, 220, 210, Math.abs(x - (15 - y)) < 2 ? 255 : 0]),
    [`${T}/item/apple.png`]: tex(16, 16, (x, y) => [220, 30, 30, (x - 8) ** 2 + (y - 8) ** 2 < 30 ? 255 : 0]),
    [`${T}/entity/pig/pig.png`]: tex(64, 32, noise(230, 150, 150)),
    [`${T}/entity/creeper/creeper.png`]: tex(64, 32, noise(60, 170, 60)),
    [`${T}/gui/widgets.png`]: tex(64, 24, noise(90, 90, 90)),
    [`${T}/particle/flame.png`]: tex(8, 8, noise(220, 150, 20)),
  };
  for (const b of ['dirt', 'stone', 'magma_block']) {
    f[`${S}/${b}.json`] = e({ variants: { '': b === 'dirt' ? [{ model: `minecraft:block/${b}` }, { model: `minecraft:block/${b}`, y: 90 }] : { model: `minecraft:block/${b}` } } });
    f[`${M}/block/${b}.json`] = e({ parent: 'minecraft:block/cube_all', textures: { all: `minecraft:block/${b === 'magma_block' ? 'magma' : b}` } });
  }
  return f;
}
export const fakeJar = (v?: object) => zipSync(fakeFiles(v), { level: 1 });
export const fakePack = () => zipSync({
  'MonPack/pack.mcmeta': e({ pack: { pack_format: 15, description: 'Pack de test', supported_formats: [15, 18] }, custom: { keep: true } }),
  'MonPack/pack.png': tex(64, 64, () => [200, 100, 20, 255]),
  'MonPack/assets/minecraft/textures/block/stone.png': tex(32, 32, () => [10, 20, 30, 255]),
  'MonPack/assets/minecraft/optifine/cit/a.properties': e('type=item\nitems=apple\n'),
  'MonPack/assets/minecraft/sounds/x.ogg': e('OggS-faux'),
});
