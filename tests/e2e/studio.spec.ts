import { expect, test } from '@playwright/test';
import { action, B, download, draw2d, hash, newProject, noErrors, openRes, pick, px, setBrush, unzip } from './helpers';
import { encodePNG } from '../../src/core/png';

declare const nxts: any; // eslint-disable-line @typescript-eslint/no-explicit-any
const DIRT = `${B}dirt.png`, RED = [255, 0, 0, 255];
const png = (w: number, h: number, c: (x: number, y: number) => number[]) => { const data = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(c(x, y), (y * w + x) * 4); return Buffer.from(encodePNG({ w, h, data })); };
const colors = (page: import('@playwright/test').Page, p: string) => page.evaluate((p) => { const b = nxts.engine.display(p), s = new Set(); for (let i = 0; i < b.data.length; i += 4) s.add(`${b.data[i]},${b.data[i + 1]},${b.data[i + 2]}`); return s.size; }, p);

test.beforeEach(async ({ page }) => { await newProject(page); await openRes(page, 'terre', 'minecraft:dirt'); await setBrush(page, { size: 1 }); });
test.afterEach(async ({ page }) => { await noErrors(page); });

test('atelier : motif, palette réduite, couleur remplacée, chacun sur son calque', async ({ page }) => {
  const h = await hash(page, DIRT), n = await page.getByTestId('layer').count();
  const fx = async (name: string) => { await page.getByRole('button', { name: 'Ajustements' }).click(); await page.getByTestId('fx').click(); await page.getByRole('dialog', { name: 'Atelier de textures' }).getByRole('button', { name, exact: true }).click(); };
  await page.evaluate(() => nxts.setApp({ menu: null, primary: '#ff0000', secondary: '#0000ff' }));
  await fx('Motif');
  await page.getByRole('button', { name: 'Appliquer', exact: true }).click();
  await expect(page.getByTestId('layer')).toHaveCount(n + 1);
  expect(await colors(page, DIRT)).toBe(2);
  expect(await px(page, DIRT, 0, 0)).toEqual(RED);
  await fx('Couleur');
  await page.getByLabel('Couleur à remplacer').fill('#ff0000');
  await page.getByLabel('Nouvelle couleur').fill('#00ff00');
  await page.getByRole('button', { name: 'Appliquer', exact: true }).click();
  expect(await px(page, DIRT, 0, 0)).toEqual([0, 255, 0, 255]);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  expect(await hash(page, DIRT)).toBe(h);
  await fx('Palette');
  await page.locator('.fxopts select').first().selectOption({ label: 'Teintures' });
  await page.getByRole('button', { name: 'Appliquer', exact: true }).click();
  expect(await colors(page, DIRT)).toBeLessThanOrEqual(16);
});

test('comparaison détaillée avec l’original', async ({ page }) => {
  await draw2d(page, [3, 3], [7, 3]);
  await action(page, 'Comparer en détail avec l’original');
  const d = page.getByRole('dialog', { name: 'Comparer avec l’original' });
  await expect(d).toContainText('5 sur 256');
  await d.getByRole('button', { name: 'Curseur' }).click();
  await d.getByLabel('Limite entre original et modification').fill('0.2');
  await d.getByRole('button', { name: 'Différences' }).click();
  await expect(d.locator('canvas')).toBeVisible();
});

test('frise : réordonner, durée propre, importer des images, export du .mcmeta', async ({ page }) => {
  await page.getByRole('tab', { name: 'Propriétés' }).click();
  await page.getByRole('button', { name: 'Animer cette texture' }).click();
  await draw2d(page, [3, 3], [7, 3]);
  const first = await px(page, DIRT, 5, 3);
  const [blue, green] = [[0, 0, 255, 255], [0, 255, 0, 255]];
  await pick(page, () => page.getByRole('button', { name: 'Importer des images' }).click(), { name: 'b_1.png', buffer: png(16, 16, () => blue) }, { name: 'b_2.png', buffer: png(32, 32, () => green) });
  await expect(page.getByRole('button', { name: /^Image \d/ })).toHaveCount(3);
  expect([await px(page, DIRT, 5, 3), await px(page, DIRT, 5, 19), await px(page, DIRT, 5, 35)]).toEqual([first, blue, green]);
  // Déplace la troisième image en tête, à la souris.
  const f = page.locator('[data-frame]'), a = (await f.nth(2).boundingBox())!, b = (await f.nth(0).boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + 20);
  await page.mouse.down();
  await page.mouse.move(b.x + 4, b.y + 20, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => [await px(page, DIRT, 5, 3), await px(page, DIRT, 5, 19), await px(page, DIRT, 5, 35)]).toEqual([green, first, blue]);
  await page.getByLabel(/^Durée de l’image/).fill('9');
  // Dessiner sur une image ne touche pas les autres.
  await f.nth(2).click();
  await setBrush(page, { size: 1 });
  await page.evaluate(() => { const d = nxts.engine.doc; nxts.engine.touch(d.path, { activeId: d.layers[d.layers.length - 1].id }); });
  await draw2d(page, [1, 1], [2, 1]);
  await action(page, 'Exporter le pack');
  const z = unzip((await download(page, () => page.getByTestId('export-zip').click())).bytes);
  expect(JSON.parse(new TextDecoder().decode(z[`${DIRT}.mcmeta`])).animation).toEqual({ frametime: 2, frames: [{ index: 0, time: 9 }, 1, 2] });
  await expect(page.getByRole('button', { name: /^Image \d/ })).toHaveCount(3);
});

test('scène : voisins reliés et lumière, sans toucher aux pixels ; on peint toujours le bloc central', async ({ page }) => {
  await openRes(page, 'barrière', 'minecraft:oak_fence');
  const alone = await page.evaluate(() => nxts.engine.model.quads.length);
  await page.evaluate(() => nxts.setApp({ view: '3d', panelOpen: false }));
  await page.getByLabel('Scène').selectOption('floor');
  await expect.poll(() => page.evaluate(() => nxts.engine.around.length)).toBe(8);
  await expect.poll(() => page.evaluate(() => nxts.engine.model.quads.length)).toBeGreaterThan(alone);
  await page.getByLabel('Scène').selectOption('build');
  await expect.poll(() => page.evaluate(() => nxts.engine.around.length)).toBeGreaterThan(40);
  await openRes(page, 'terre', 'minecraft:dirt');
  await page.getByLabel('Scène').selectOption('wall');
  await page.evaluate(() => { nxts.setApp({ light: 'night' }); nxts.view3d.go('north'); });
  await page.waitForTimeout(900);
  const r = (await page.getByTestId('view3d').boundingBox())!, p = await page.evaluate(() => nxts.view3d.project([8, 8, 0])), h = await hash(page, DIRT);
  await page.mouse.click(r.x + p.x, r.y + p.y);
  await expect.poll(() => hash(page, DIRT)).not.toBe(h);
  await page.getByLabel('Scène').selectOption('single');
  await expect.poll(() => page.evaluate(() => nxts.engine.around.length)).toBe(0);
});

test('copier une face sur une autre', async ({ page }) => {
  await openRes(page, 'herbe', 'minecraft:grass_block');
  await page.getByRole('group', { name: 'Faces du bloc' }).getByRole('button', { name: 'Dessous' }).click();
  await page.getByRole('button', { name: 'Copier la face' }).click();
  await page.getByRole('group', { name: 'Faces du bloc' }).getByRole('button', { name: 'Dessus' }).click();
  await page.getByRole('button', { name: 'Coller ici' }).click();
  const [top, bottom] = await page.evaluate(() => ['up', 'down'].map((d) => { const q = nxts.engine.model.quads.find((k: any) => k.dir === d), b = nxts.engine.display(q.tex), t = nxts.engine.tintOf(q.tex) ?? [1, 1, 1]; let s = 0; for (let i = 0; i < b.data.length; i++) s += i % 4 === 3 ? 0 : b.data[i] * t[i % 4]; return s / (b.w * b.h); }));
  expect(Math.abs(top - bottom)).toBeLessThan(40);
});

test('variante aléatoire : textures copiées, annulable, exportée', async ({ page }) => {
  await draw2d(page, [3, 3], [7, 3]);
  const V = `${B}dirt_v2.png`, h = await hash(page, DIRT);
  await page.getByRole('tab', { name: 'Propriétés' }).click();
  await page.getByRole('button', { name: 'Ajouter une variante aléatoire' }).click();
  await expect.poll(() => page.evaluate(() => nxts.engine.tex)).toBe(V);
  expect(await hash(page, V)).toBe(h);
  await draw2d(page, [3, 9], [7, 9]);
  await expect.poll(() => hash(page, V)).not.toBe(h);
  expect(await hash(page, DIRT)).toBe(h);
  await page.getByLabel('Affichée').selectOption('0');
  await expect.poll(() => page.evaluate(() => nxts.engine.tex)).toBe(DIRT);
  await action(page, 'Exporter le pack');
  const z = unzip((await download(page, () => page.getByTestId('export-zip').click())).bytes), j = (p: string) => JSON.parse(new TextDecoder().decode(z[p]));
  expect(j('assets/minecraft/models/block/dirt_v2.json')).toEqual({ parent: 'minecraft:block/dirt', textures: expect.objectContaining({ all: 'minecraft:block/dirt_v2' }) });
  expect(j('assets/minecraft/blockstates/dirt.json').variants['']).toHaveLength(3);
  expect(z[V]).toBeTruthy();
});
