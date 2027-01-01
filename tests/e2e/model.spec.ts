import { expect, test, type Page } from '@playwright/test';
import { action, at3d, B, download, drag, errors, newProject, noErrors, openRes, pick, px, saved, setBrush, unzip } from './helpers';

declare const nxts: any; // eslint-disable-line @typescript-eslint/no-explicit-any
const DIRT = 'assets/minecraft/models/block/dirt.json', RED = [255, 0, 0, 255];
test.afterEach(async ({ page }) => { await noErrors(page); void errors; });

const openModel = async (page: Page, search: string, id: string) => { await openRes(page, search, id); await page.getByRole('button', { name: 'Modèle', exact: true }).click(); await expect(page.getByTestId('elements').or(page.locator('.mlist'))).toBeVisible(); };
const els = (page: Page) => page.evaluate(() => nxts.engine.me.base.elements);
const handle = async (page: Page, id: string) => { const r = (await page.getByTestId('view3d').boundingBox())!; const h = await page.evaluate((id) => nxts.view3d.handles().find((k: any) => k.id === id), id); return { x: r.x + h.x, y: r.y + h.y }; }; // eslint-disable-line @typescript-eslint/no-explicit-any
const field = async (page: Page, name: string, v: string) => { const f = page.getByLabel(name, { exact: true }); await f.fill(v); await f.press('Enter'); };
const exported = async (page: Page) => { await page.evaluate(() => nxts.setApp({ menu: null })); await action(page, 'Exporter le pack'); const d = await download(page, () => page.getByRole('dialog').getByRole('button', { name: /^Exporter/ }).last().click()); return unzip(d.bytes); };
const json = (b: Uint8Array) => JSON.parse(new TextDecoder().decode(b));

test('modèle : poignées, champs, éléments, annulation, export et réouverture', async ({ page }) => {
  await newProject(page, 'Modèles');
  await openModel(page, 'terre', 'minecraft:dirt');
  expect(await els(page)).toHaveLength(1);
  // Poignée « taille » du dessus : on l'abaisse.
  await page.getByRole('button', { name: 'Changer la taille' }).click();
  const up = await handle(page, 'up'), low = await at3d(page, [8, 8, 8]);
  await drag(page, [up, { x: up.x, y: low.y }]);
  const h = (await els(page))[0].to[1];
  expect(h).toBeGreaterThan(3); expect(h).toBeLessThan(13); expect(Number.isInteger(h)).toBe(true);
  await page.keyboard.press('Control+z');
  expect((await els(page))[0].to[1]).toBe(16);
  await page.keyboard.press('Control+Shift+z');
  expect((await els(page))[0].to[1]).toBe(h);
  // Nouvel élément, réglé au clavier puis déplacé à la poignée.
  await page.getByRole('button', { name: 'Petit cube' }).click();
  await field(page, 'Position Y', String(h));
  await field(page, 'Taille H', '2,5');
  expect((await els(page))[1]).toMatchObject({ from: [4, h, 4], to: [12, h + 2.5, 12] });
  await page.getByRole('button', { name: 'Déplacer l’élément' }).click();
  const x = await handle(page, 'x'), c = await at3d(page, [8, h + 1.25, 8]);
  await drag(page, [x, { x: x.x + (x.x - c.x), y: x.y + (x.y - c.y) }]);
  const moved = (await els(page))[1];
  expect(moved.from[0]).toBeGreaterThan(5); expect(moved.to[0] - moved.from[0]).toBe(8); expect(moved.from[2]).toBe(4);
  // Version 1.21.1 : seuls les multiples de 22,5° existent.
  await field(page, 'Angle', '30');
  expect((await els(page))[1].rotation).toMatchObject({ axis: 'y', angle: 22.5 });
  await page.keyboard.press('Escape');
  await page.getByTestId('elements').locator('.el').nth(1).locator('.txt').click();
  await page.getByRole('button', { name: /Dupliquer l’élément/ }).click();
  await page.getByRole('button', { name: /Supprimer l’élément/ }).click();
  expect(await els(page)).toHaveLength(2);
  await saved(page);
  const want = await els(page), out = await exported(page);
  expect(json(out[DIRT])).toMatchObject({ parent: 'minecraft:block/cube_all', elements: want });
  await page.reload();
  await page.getByRole('button', { name: 'Ouvrir Modèles' }).click();
  await expect.poll(() => page.evaluate(() => nxts.engine.model.quads.length)).toBe(12);
});

test('modèle : choisir une face en 3D, glisser ses UV en 2D, changer sa texture', async ({ page }) => {
  await newProject(page);
  await openModel(page, 'terre', 'minecraft:dirt');
  const p = await at3d(page, [8, 16, 8]);
  await page.keyboard.press('Escape');
  await page.mouse.click(p.x, p.y);
  await expect(page.getByRole('button', { name: 'Dessus', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const r = (await page.getByTestId('view2d').boundingBox())!, at = async (u: number, v: number) => { const q = await page.evaluate(([u, v]) => nxts.view2d.toScreen(u, v), [u, v] as const); return { x: r.x + q.x, y: r.y + q.y }; };
  await drag(page, [await at(16, 16), await at(10, 6)]);
  expect((await els(page))[0].faces.up.uv).toEqual([0, 0, 10, 6]);
  await drag(page, [await at(5, 3), await at(8, 7)]);
  expect((await els(page))[0].faces.up.uv).toEqual([3, 4, 13, 10]);
  await page.getByRole('button', { name: 'Tourner la texture d’un quart de tour' }).click();
  await page.getByRole('button', { name: 'Changer…' }).click();
  await page.getByLabel('Rechercher une texture').fill('pierre');
  await page.locator('.texgrid button').first().click();
  const m = await page.evaluate(() => nxts.engine.me.base);
  expect(m.textures.stone).toBe('minecraft:block/stone');
  expect(m.elements[0].faces.up).toMatchObject({ texture: '#stone', rotation: 90, uv: [3, 4, 13, 10] });
  await expect.poll(() => page.evaluate(() => nxts.engine.tex)).toBe(`${B}stone.png`);
  for (let i = 0; i < 4; i++) await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => nxts.engine.files.has('assets/minecraft/models/block/dirt.json'))).toBe(false);
  expect((await els(page))[0].faces.up.uv).toBeUndefined();
});

test('modèle : texture neuve peinte en 3D puis exportée', async ({ page }) => {
  await newProject(page);
  await openModel(page, 'terre', 'minecraft:dirt');
  await page.getByRole('button', { name: 'Nouvelle texture' }).click();
  await page.getByLabel('Nom du fichier').fill('terre_neuve');
  await page.getByRole('button', { name: 'Créer', exact: true }).click();
  await page.getByRole('button', { name: 'Peindre', exact: true }).click();
  await setBrush(page, { size: 1 });
  const p = await at3d(page, [8.5, 16, 8.5]), T = `${B}terre_neuve.png`;
  await expect.poll(() => page.evaluate((t) => !!nxts.engine.display(t), T)).toBe(true);
  await page.mouse.click(p.x, p.y);
  expect(await px(page, T, 8, 8)).toEqual(RED);
  const out = await exported(page);
  expect(json(out[DIRT]).elements[0].faces.up.texture).toBe('#terre_neuve');
  expect(out[T]).toBeDefined();
});

test('modèle : objet plat converti, JSON avancé, import et retour à l’original', async ({ page }) => {
  await newProject(page);
  await openModel(page, 'pomme', 'minecraft:apple');
  await page.locator('.mlist button').first().click();
  await expect(page.getByTestId('elements').locator('.el')).toHaveCount(1);
  await page.getByRole('button', { name: 'Voir le JSON' }).click();
  const box = page.getByLabel('JSON du modèle'), src = JSON.parse(await box.inputValue());
  await box.fill('{"elements":[{"from":[0,0],"to":[1,1,1]}]}');
  await page.getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.getByRole('alert')).toContainText('« from »');
  src.champ_inconnu = { garde: true }; src.elements[0].note = 'x';
  await box.fill(JSON.stringify(src));
  await page.getByRole('button', { name: 'Appliquer' }).click();
  await page.keyboard.press('ArrowUp');
  const out = json((await exported(page))['assets/minecraft/models/item/apple.json']);
  expect(out).toMatchObject({ champ_inconnu: { garde: true }, elements: [{ note: 'x', from: [0, 0, 6.5] }] });
  expect(out.parent).toBeUndefined();
  await pick(page, () => page.getByRole('button', { name: 'Importer un .json' }).click(), { name: 'm.json', buffer: Buffer.from(JSON.stringify({ textures: { a: 'block/absente' }, elements: [{ from: [0, 0, 0], to: [8, 8, 8], faces: { up: { texture: '#a' } } }] })) });
  await expect.poll(() => page.evaluate(() => nxts.engine.model.quads.map((q: any) => q.tex))).toEqual(['missingno']); // eslint-disable-line @typescript-eslint/no-explicit-any
  await page.getByRole('button', { name: 'Modèle d’origine' }).click();
  await expect(page.locator('.side')).toContainText('Terminer');
  await page.getByRole('button', { name: 'Terminer' }).click();
  await expect.poll(() => page.evaluate(() => nxts.engine.model.kind)).toBe('item');
});
