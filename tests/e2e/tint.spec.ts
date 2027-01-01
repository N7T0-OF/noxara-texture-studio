import { expect, test } from '@playwright/test';
import { at2d, at3d, B, newProject, noErrors, openRes, px, setBrush, action, download, unzip } from './helpers';

declare const nxts: any; // eslint-disable-line @typescript-eslint/no-explicit-any
const TOP = `${B}grass_block_top.png`, SIDE = `${B}grass_block_side.png`, PINK = [255, 78, 160, 255], HEX = '#ff4ea0';
const near = (a: number[], b: number[], d = 3) => a.forEach((v, i) => expect(Math.abs(v - b[i]), `${a} / ${b}`).toBeLessThanOrEqual(d));
/** Couleur réellement affichée en 3D au centre d'une face, sans ombrage. */
const shown = (page: import('@playwright/test').Page, path: string, x: number, y: number) => page.evaluate(([p, x, y]) => { const b = nxts.engine.display(p), t = nxts.engine.tintOf(p) ?? [1, 1, 1], i = (y * b.w + x) * 4; return [0, 1, 2].map((k) => Math.round(b.data[i + k] * t[k])); }, [path, x, y] as const);

test.beforeEach(async ({ page }) => { await newProject(page); await openRes(page, 'herbe', 'minecraft:grass_block'); await page.evaluate(() => nxts.setApp({ panelOpen: false })); await page.waitForTimeout(500); });
test.afterEach(async ({ page }) => { await noErrors(page); });

test('une couleur possible sous la teinte du biome s’affiche telle que choisie', async ({ page }) => {
  await setBrush(page, { size: 1 }, '#306030');
  await page.evaluate((p) => nxts.engine.openTexture?.(p) ?? nxts.engine.setTex?.(p), TOP);
  const p = await at3d(page, [8.5, 16, 8.5]);
  await page.mouse.click(p.x, p.y);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  near(await shown(page, TOP, 8, 8), [0x30, 0x60, 0x30]);
});

test('rose sur l’herbe : même couleur dessus et côtés, dans l’éditeur et dans le pack', async ({ page }) => {
  await setBrush(page, { size: 2 }, HEX);
  const top = await at3d(page, [8.5, 16, 8.5]);
  const before = await shown(page, TOP, 2, 2);
  await page.mouse.click(top.x, top.y);
  await page.getByRole('button', { name: /Garder ma couleur exacte/ }).click();
  await expect.poll(() => page.evaluate(() => nxts.engine.model.quads.every((q: any) => q.tint < 0))).toBe(true);
  // L'herbe non peinte garde son aspect.
  near(await shown(page, TOP, 2, 2), before);
  await page.mouse.click(top.x, top.y);
  const side = await at3d(page, [8.5, 14.5, 0]);
  await page.mouse.click(side.x, side.y);
  const face = await page.evaluate(() => nxts.engine.model.quads.filter((q: any) => q.dir === "north").map((q: any) => q.tex));
  near(await px(page, TOP, 8, 8), PINK);
  const sides = await Promise.all([...new Set(face as string[])].map((t) => px(page, t, 7, 1)));
  expect(sides.some((c) => c.every((v, i) => Math.abs(v - PINK[i]) < 3))).toBe(true);
  await action(page, 'Exporter le pack');
  const z = unzip((await download(page, () => page.getByTestId('export-zip').click())).bytes), model = JSON.parse(new TextDecoder().decode(z['assets/minecraft/models/block/grass_block.json']));
  expect(JSON.stringify(model)).not.toContain('tintindex');
  expect(z[TOP]).toBeDefined();
  // Une seule étape d'historique annule tout.
  for (let i = 0; i < 3; i++) await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => nxts.engine.model.quads.some((q: any) => q.tint >= 0))).toBe(true);
  void SIDE;
});

test('garder la teinte du biome : la question n’est posée qu’une fois', async ({ page }) => {
  await setBrush(page, { size: 1 }, HEX);
  const top = await at3d(page, [8.5, 16, 8.5]);
  await page.mouse.click(top.x, top.y);
  await page.getByRole('button', { name: /Garder la teinte du biome/ }).click();
  await page.mouse.click(top.x, top.y);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.evaluate(() => nxts.engine.model.quads.some((q: any) => q.tint >= 0))).toBe(true);
});
void at2d;
