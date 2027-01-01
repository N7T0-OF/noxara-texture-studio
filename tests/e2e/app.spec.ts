import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodePNG } from '../../src/core/png';
import { fakePack, tex } from '../fixture';
import { action, errors, at2d, at3d, B, download, drag, draw2d, hash, newProject, noErrors, openRes, pick, px, saved, setBrush, start, unzip } from './helpers';

declare const nxts: any; // eslint-disable-line @typescript-eslint/no-explicit-any
const DIRT = `${B}dirt.png`, STONE = `${B}stone.png`, RED = [255, 0, 0, 255];

test.afterEach(async ({ page }) => { await noErrors(page); });

test('télécharge une version chez Mojang (simulé) et vérifie son empreinte', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'Playwright n’intercepte pas les requêtes des workers dans WebKit');
  await start(page);
  await page.getByTestId('new-project').click();
  await expect(page.getByTestId('version')).toHaveValue('1.21.1');
  await page.getByTestId('create').click();
  await expect(page.getByTestId('save-state')).toContainText('1.21.1', { timeout: 15_000 });
  await openRes(page, 'terre', 'minecraft:dirt');
  await expect(page.locator('.res.on')).toContainText('Terre');
});

test('projets : renommer, dupliquer, rouvrir après rechargement, supprimer', async ({ page }) => {
  await newProject(page, 'Alpha');
  await openRes(page, 'terre', 'minecraft:dirt');
  await setBrush(page, { size: 1 });
  await draw2d(page, [3, 3], [9, 3]);
  const h = await hash(page, DIRT);
  await saved(page);
  await page.reload();
  await page.getByRole('button', { name: 'Ouvrir Alpha' }).click();
  await expect(page.getByTestId('layer').first()).toBeVisible();
  await expect.poll(() => hash(page, DIRT)).toBe(h);
  await expect(page.getByTestId('layer')).toHaveCount(2);
  await page.getByRole('button', { name: 'Galerie' }).click();

  const card = page.getByTestId('project').filter({ hasText: 'Alpha' });
  await expect(card.locator('img')).toBeVisible();
  await card.getByRole('button', { name: 'Actions' }).click();
  await page.getByRole('button', { name: 'Dupliquer' }).click();
  await expect(page.getByTestId('project')).toHaveCount(2);
  const copy = page.getByTestId('project').filter({ hasText: /copie/i });
  await copy.getByRole('button', { name: 'Actions' }).click();
  await page.getByRole('button', { name: 'Renommer' }).click();
  await page.locator('input.name').fill('Bêta');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Ouvrir Bêta' })).toBeVisible();
  // Modifier la copie ne touche pas l'original.
  await page.getByRole('button', { name: 'Ouvrir Bêta' }).click();
  await expect(page.getByTestId('layer').first()).toBeVisible();
  await draw2d(page, [3, 10], [9, 10]);
  await expect.poll(() => hash(page, DIRT)).not.toBe(h);
  await saved(page);
  await page.goBack();
  await page.getByRole('button', { name: 'Ouvrir Alpha' }).click();
  await expect(page.getByTestId('layer').first()).toBeVisible();
  await expect.poll(() => hash(page, DIRT)).toBe(h);
  await page.getByRole('button', { name: 'Galerie' }).click();
  await page.getByTestId('project').filter({ hasText: 'Alpha' }).getByRole('button', { name: 'Actions' }).click();
  await page.locator('.menu').getByRole('button', { name: 'Supprimer' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
  await expect(page.getByTestId('project')).toHaveCount(1);
});

test('peinture 2D : trait continu, annulation, synchronisation avec la 3D', async ({ page }) => {
  await newProject(page);
  await openRes(page, 'terre', 'minecraft:dirt');
  await setBrush(page, { size: 1 });
  const before = await hash(page, DIRT);
  await draw2d(page, [1, 8], [14, 8]);
  for (let x = 1; x <= 14; x++) expect(await px(page, DIRT, x, 8)).toEqual(RED);
  expect(await px(page, DIRT, 0, 8)).not.toEqual(RED);
  // La vue 3D montre le trait : on lit l'écran au milieu de la face visible.
  await page.waitForTimeout(250);
  const p = await at3d(page, [16, 7.5, 8]);
  const shot = decodePNG(new Uint8Array(await page.screenshot({ clip: { x: Math.round(p.x) - 1, y: Math.round(p.y) - 1, width: 3, height: 3 }, scale: 'css' })));
  expect(shot.data[16]).toBeGreaterThan(120);
  expect(shot.data[17]).toBeLessThan(40);
  await page.keyboard.press('Control+z');
  expect(await hash(page, DIRT)).toBe(before);
  await page.keyboard.press('Control+Shift+z');
  expect(await px(page, DIRT, 5, 8)).toEqual(RED);
});

test('peinture 3D : un trait traverse l’arête de deux faces indépendantes', async ({ page }) => {
  await newProject(page);
  await openRes(page, 'terre', 'minecraft:dirt');
  await page.getByRole('button', { name: 'Rendre les faces indépendantes' }).click();
  await expect.poll(() => page.evaluate(() => new Set(nxts.engine.model.quads.map((q: any) => q.tex)).size)).toBe(6);
  await setBrush(page, { size: 2 });
  await page.waitForTimeout(400);
  // De l'est vers le nord, à mi-hauteur, par-dessus l'arête verticale.
  await drag(page, [await at3d(page, [16, 8, 7]), await at3d(page, [16, 8, 0]), await at3d(page, [7, 8, 0])], 10);
  const painted = await page.evaluate(() => Object.fromEntries(nxts.engine.model.quads.map((q: any) => { const b = nxts.engine.display(q.tex); let n = 0; for (let i = 0; b && i < b.data.length; i += 4) if (b.data[i] === 255 && !b.data[i + 1]) n++; return [q.dir, n]; })));
  expect(painted.east).toBeGreaterThan(8);
  expect(painted.north).toBeGreaterThan(8);
  expect(painted.up + painted.down + painted.south + painted.west).toBe(0);
  // Une seule étape d'historique pour tout le trait.
  await page.keyboard.press('Control+z');
  const left = await page.evaluate(() => nxts.engine.model.quads.some((q: any) => { const b = nxts.engine.display(q.tex); for (let i = 0; b && i < b.data.length; i += 4) if (b.data[i] === 255 && !b.data[i + 1]) return true; return false; }));
  expect(left).toBe(false);
});

test('calques : ordre, opacité, fusion, masque, verrou, groupe', async ({ page }) => {
  await newProject(page);
  await openRes(page, 'terre', 'minecraft:dirt');
  await setBrush(page, { size: 3 });
  await draw2d(page, [4, 4], [8, 4]);
  await page.getByRole('button', { name: 'Nouveau calque' }).click();
  await setBrush(page, { size: 3 }, '#0000ff');
  await draw2d(page, [4, 4], [8, 4]);
  expect(await px(page, DIRT, 6, 4)).toEqual([0, 0, 255, 255]);
  await expect(page.getByTestId('layer')).toHaveCount(3);
  // Glisser le calque du dessus sous le suivant.
  const rows = page.getByTestId('layer'), a = (await rows.nth(0).locator('.grip').boundingBox())!, b = (await rows.nth(1).boundingBox())!;
  await drag(page, [{ x: a.x + 8, y: a.y + 15 }, { x: a.x + 30, y: b.y + b.height - 6 }], 6);
  await expect.poll(() => px(page, DIRT, 6, 4)).toEqual(RED);
  await page.keyboard.press('Control+z');
  // Opacité à 50 %.
  await rows.nth(0).click();
  const op = page.locator('.layer-opts input[type=range]');
  await op.focus();
  const box = (await op.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(async () => (await px(page, DIRT, 6, 4))[0]).toBeGreaterThan(80);
  await page.locator('.layer-opts select').selectOption('multiply');
  await expect.poll(async () => (await px(page, DIRT, 6, 4))[2]).toBeLessThan(10);
  // Calque verrouillé : impossible de dessiner.
  await rows.nth(0).getByRole('button', { name: 'Verrouiller' }).click();
  const h = await hash(page, DIRT);
  await draw2d(page, [2, 12], [10, 12]);
  expect(await hash(page, DIRT)).toBe(h);
  await expect(page.locator('.toast')).toBeVisible();
  await rows.nth(0).getByRole('button', { name: 'Déverrouiller' }).click();
  // Masquer le calque, puis fusionner vers le bas.
  await rows.nth(0).getByRole('button', { name: 'Masquer' }).click();
  expect(await px(page, DIRT, 6, 4)).toEqual(RED);
  await rows.nth(0).getByRole('button', { name: 'Afficher' }).click();
  await page.getByRole('button', { name: 'Ajouter un masque' }).click();
  await setBrush(page, { size: 3 }, '#000000');
  await draw2d(page, [4, 4], [8, 4]);
  await expect.poll(() => px(page, DIRT, 6, 4)).toEqual(RED);
  await page.getByRole('button', { name: 'Fusionner vers le bas' }).click();
  await expect(page.getByTestId('layer')).toHaveCount(2);
  expect(await px(page, DIRT, 6, 4)).toEqual(RED);
  await page.getByRole('button', { name: 'Plus d’actions' }).click();
  await page.getByRole('button', { name: 'Mettre dans un groupe' }).click();
  await expect(page.locator('[data-group="1"]')).toHaveCount(1);
  expect(await px(page, DIRT, 6, 4)).toEqual(RED);
});

test('outils : gomme, pot, pipette, sélection, copier-coller, transformation', async ({ page }) => {
  await newProject(page);
  await openRes(page, 'terre', 'minecraft:dirt');
  const orig = await px(page, DIRT, 5, 5);
  await setBrush(page, { size: 1 });
  await draw2d(page, [5, 5], [7, 5]);
  await page.keyboard.press('e');
  await page.evaluate(() => { const s = nxts.app(); nxts.setApp({ eraserId: 'pixel', brushes: s.brushes.map((b: any) => (b.id === 'pixel' ? { ...b, size: 1 } : b)) }); });
  await draw2d(page, [5, 5]);
  await expect.poll(() => px(page, DIRT, 5, 5)).toEqual(orig);
  await page.keyboard.press('i');
  const c = await px(page, DIRT, 10, 10);
  await draw2d(page, [10, 10]);
  await expect.poll(() => page.evaluate(() => nxts.app().primary)).toBe('#' + c.slice(0, 3).map((k) => k.toString(16).padStart(2, '0')).join(''));
  // Sélection rectangulaire, remplissage, copie, collage, déplacement.
  await page.evaluate(() => nxts.setApp({ primary: '#00ff00' }));
  await page.keyboard.press('m');
  await draw2d(page, [1, 1], [3, 3]);
  await page.getByRole('button', { name: 'Remplir' }).click();
  expect(await px(page, DIRT, 2, 2)).toEqual([0, 255, 0, 255]);
  expect(await px(page, DIRT, 5, 2)).not.toEqual([0, 255, 0, 255]);
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await expect(page.getByTestId('layer')).toHaveCount(3);
  await page.keyboard.press('Control+d');
  await page.keyboard.press('v');
  const [p, q] = [await at2d(page, 2, 2), await at2d(page, 10, 2)];
  await drag(page, [p, q], 8);
  await expect.poll(() => px(page, DIRT, 10, 2)).toEqual([0, 255, 0, 255]);
  expect(await px(page, DIRT, 2, 2)).toEqual([0, 255, 0, 255]);
  await page.keyboard.press('Control+d');
  // Le pot remplit la zone de même couleur.
  await page.evaluate(() => nxts.setApp({ primary: '#ff00ff', tolerance: 0, sampleAll: true, contiguous: true }));
  await page.keyboard.press('g');
  await draw2d(page, [10, 2]);
  await expect.poll(() => px(page, DIRT, 11, 1)).toEqual([255, 0, 255, 255]);
  expect(await px(page, DIRT, 2, 2)).toEqual([0, 255, 0, 255]);
});

test('résolution : 28 × 28 et 32 × 32, calques conservés, annulable', async ({ page }) => {
  await newProject(page);
  await openRes(page, 'terre', 'minecraft:dirt');
  await setBrush(page, { size: 2 });
  await draw2d(page, [4, 4], [8, 4]);
  for (const n of ['28 × 28', '32 × 32']) {
    await page.getByTestId('resolution').click();
    await page.getByRole('dialog').getByRole('button', { name: n }).click();
    await page.getByRole('button', { name: 'Appliquer' }).click();
    await expect(page.getByTestId('resolution')).toContainText(n);
  }
  await expect(page.getByTestId('layer')).toHaveCount(2);
  expect(await page.evaluate(() => nxts.engine.doc.layers.map((l: any) => l.buf.w))).toEqual([32, 32]);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('resolution')).toContainText('16 × 16');
});

test('import : un doublon n’est jamais écrasé sans choix, comparaison, calque, duplication', async ({ page }) => {
  await newProject(page);
  await openRes(page, 'pierre', 'minecraft:stone');
  await setBrush(page, { size: 2 });
  await draw2d(page, [4, 4], [8, 4]);
  const mine = await hash(page, STONE), pack = { name: 'pack.zip', buffer: Buffer.from(fakePack()) };
  const imp = () => pick(page, () => action(page, 'Importer un pack'), pack);
  await imp();
  const dlg = page.getByRole('dialog');
  await expect(dlg).toContainText('Pack de test');
  await expect(dlg).toContainText('ne vise pas 1.21.1');
  await expect(dlg.getByLabel(`Action pour ${STONE}`)).toHaveValue('skip');
  await dlg.getByRole('button', { name: 'Comparer' }).click();
  await expect(dlg).toContainText('À importer · 32×32');
  await dlg.getByRole('button', { name: /^Importer \d/ }).click();
  await expect(page.locator('.toast.ok')).toBeVisible();
  expect(await hash(page, STONE)).toBe(mine);
  // Deuxième import : en calque, sans perdre le dessin.
  await imp();
  await dlg.getByLabel(`Action pour ${STONE}`).selectOption('layer');
  await dlg.getByRole('button', { name: /^Importer \d/ }).click();
  await expect(page.getByTestId('layer')).toHaveCount(3);
  // Troisième : duplication sous un autre nom.
  await imp();
  await dlg.getByLabel(`Action pour ${STONE}`).selectOption('duplicate');
  await dlg.getByRole('button', { name: /^Importer \d/ }).click();
  await expect.poll(() => page.evaluate((p) => nxts.engine.files.has(p), `${B}stone_1.png`)).toBe(true);
  // Remplacement explicite.
  await imp();
  await dlg.getByLabel(`Action pour ${STONE}`).selectOption('replace');
  await dlg.getByRole('button', { name: /^Importer \d/ }).click();
  await expect.poll(async () => (await px(page, STONE, 0, 0))).toEqual([10, 20, 30, 255]);
});

test('export : pack valide, sans texture Vanilla intacte, et projet .nxts fidèle', async ({ page }) => {
  await newProject(page, 'Mon pack');
  await openRes(page, 'pierre', 'minecraft:stone');
  await openRes(page, 'terre', 'minecraft:dirt');
  await setBrush(page, { size: 2 });
  await draw2d(page, [4, 4], [8, 4]);
  const h = await hash(page, DIRT);
  await action(page, 'Exporter le pack');
  await page.getByLabel('Description en jeu').fill('Éclatant');
  const zip = await download(page, () => page.getByTestId('export-zip').click());
  expect(zip.name).toMatch(/\.zip$/);
  const f = unzip(zip.bytes);
  expect(Object.keys(f).filter((k) => !k.endsWith('/')).sort()).toEqual([DIRT, 'pack.mcmeta', 'pack.png']);
  const meta = JSON.parse(new TextDecoder().decode(f['pack.mcmeta']));
  expect(meta.pack).toMatchObject({ pack_format: 34, description: 'Éclatant' });
  const img = decodePNG(f[DIRT]);
  expect([img.w, img.h]).toEqual([16, 16]);
  expect([...img.data.slice((4 * 16 + 6) * 4, (4 * 16 + 6) * 4 + 4)]).toEqual(RED);
  // Projet modifiable : aller-retour complet, calques compris.
  await action(page, 'Exporter le pack');
  const nx = await download(page, () => page.getByRole('button', { name: 'Projet modifiable (.nxts)' }).click());
  await page.getByRole('button', { name: 'Galerie' }).click();
  await pick(page, () => page.getByRole('button', { name: 'Ouvrir un .nxts ou un pack .zip' }).click(), { name: 'x.nxts', buffer: nx.bytes });
  await expect(page.getByTestId('layer')).toHaveCount(2);
  await expect.poll(() => hash(page, DIRT)).toBe(h);
});

test('ouvre un resource pack existant et le réexporte à l’identique', async ({ page }) => {
  await newProject(page);
  await page.getByRole('button', { name: 'Galerie' }).click();
  await pick(page, () => page.getByRole('button', { name: 'Ouvrir un .nxts ou un pack .zip' }).click(), { name: 'Joli.zip', buffer: Buffer.from(fakePack()) });
  await page.getByRole('dialog').getByRole('button', { name: /^Importer \d/ }).click();
  await expect(page.locator('.toast.ok')).toBeVisible();
  await action(page, 'Exporter le pack');
  await expect(page.getByRole('button', { name: 'Pack complet' })).toHaveAttribute('aria-pressed', 'true');
  const f = unzip((await download(page, () => page.getByTestId('export-zip').click())).bytes), src = unzip(fakePack());
  for (const k of ['assets/minecraft/optifine/cit/a.properties', 'assets/minecraft/sounds/x.ogg', STONE]) expect(Buffer.compare(Buffer.from(f[k]), Buffer.from(src[`MonPack/${k}`]))).toBe(0);
  expect(JSON.parse(new TextDecoder().decode(f['pack.mcmeta'])).custom).toEqual({ keep: true });
});

test('comparaison avec l’original sans perte', async ({ page }) => {
  await newProject(page);
  await openRes(page, 'terre', 'minecraft:dirt');
  const orig = await hash(page, DIRT);
  await setBrush(page, { size: 3 });
  await draw2d(page, [4, 4], [8, 8]);
  const mine = await hash(page, DIRT);
  await page.getByTestId('compare').click();
  await expect(page.locator('.badge')).toBeVisible();
  await expect.poll(() => hash(page, DIRT)).toBe(orig);
  await page.getByTestId('compare').click();
  await expect.poll(() => hash(page, DIRT)).toBe(mine);
});

test('animation : images, lecture et export du .mcmeta', async ({ page }) => {
  await newProject(page);
  await openRes(page, 'magma', 'minecraft:magma_block');
  await page.getByRole('tab', { name: 'Propriétés' }).click();
  await expect(page.locator('.props .tl button')).toHaveCount(3);
  await page.locator('.props .tl button').nth(1).click();
  await setBrush(page, { size: 2 });
  await draw2d(page, [4, 20], [8, 20]);
  const M = `${B}magma.png`;
  expect(await px(page, M, 6, 16 + 4)).toEqual(RED);
  expect(await px(page, M, 6, 4)).not.toEqual(RED);
  await page.getByRole('button', { name: 'Dupliquer l’image' }).click();
  await expect(page.locator('.props .tl button')).toHaveCount(4);
  await page.getByLabel('Durée commune (ticks)').fill('7');
  await page.locator('.props').getByRole('button', { name: 'Lire l’animation' }).click();
  const a = await page.evaluate((p) => nxts.engine.frameInfo(p).index, M);
  await expect.poll(() => page.evaluate((p) => nxts.engine.frameInfo(p).index, M)).not.toBe(a);
  await page.locator('.props').getByRole('button', { name: 'Pause' }).click();
  await action(page, 'Exporter le pack');
  const f = unzip((await download(page, () => page.getByTestId('export-zip').click())).bytes);
  expect(decodePNG(f[M]).h).toBe(64);
  expect(JSON.parse(new TextDecoder().decode(f[`${M}.mcmeta`])).animation).toMatchObject({ frametime: 7, interpolate: true });
});

test('objets et entités : modèle 3D et peinture', async ({ page }) => {
  await newProject(page);
  await openRes(page, 'diamond sword', 'minecraft:diamond_sword');
  expect(await page.evaluate(() => nxts.engine.model.kind)).toBe('item');
  await openRes(page, 'creeper', 'creeper');
  expect(await page.evaluate(() => nxts.engine.model.kind)).toBe('entity');
  await page.evaluate(() => nxts.setApp({ view: '3d' }));
  await setBrush(page, { size: 2 });
  await page.waitForTimeout(400);
  const t = await page.evaluate(() => nxts.engine.tex), h = await hash(page, t);
  const mid = await page.evaluate(() => { const q = nxts.engine.model.quads.find((k: any) => k.part.startsWith('Corps') && k.part.endsWith('avant')); return q.o.map((v: number, i: number) => v + (q.eu[i] + q.ev[i]) / 2); });
  const p = await at3d(page, mid);
  await drag(page, [p, { x: p.x, y: p.y + 30 }]);
  expect(await hash(page, t)).not.toBe(h);
});

test('pinceaux : réglage, copie, export et réimport, empreinte image', async ({ page }) => {
  await newProject(page);
  await openRes(page, 'terre', 'minecraft:dirt');
  await page.locator('.ctx .chip').first().click();
  const pop = page.locator('.brushpop'), mine = async () => { await pop.getByRole('button', { name: 'Mes pinceaux', exact: true }).click(); return pop.locator('.blist button'); };
  await expect(pop.locator('.blist button').first()).toBeVisible();
  await pop.getByRole('button', { name: /Créer un pinceau/ }).click();
  await pop.getByLabel('Nom du pinceau').fill('Mousse');
  await pop.getByLabel('Taille', { exact: true }).fill('3');
  await pop.getByRole('button', { name: 'Retour à la bibliothèque' }).click();
  await expect(await mine()).toHaveCount(1);
  const f = await download(page, () => pop.getByRole('button', { name: 'Exporter mes pinceaux' }).click());
  await pick(page, () => pop.getByRole('button', { name: 'Importer des pinceaux ou une image comme empreinte' }).click(), { name: f.name, buffer: f.bytes }, { name: 'tampon.png', buffer: Buffer.from(tex(8, 8, (x, y) => [0, 0, 0, (x + y) % 2 ? 255 : 0])) });
  await expect(await mine()).toHaveCount(3);
  await expect(pop.locator('.blist button', { hasText: 'Mousse' })).toHaveCount(2);
  await pop.getByRole('button', { name: 'Fermer' }).click();
  const h = await hash(page, DIRT);
  await draw2d(page, [8, 8]);
  await expect.poll(() => hash(page, DIRT)).not.toBe(h);
});

test('fluidité : trait en 1024 × 1024', async ({ page }) => {
  await newProject(page);
  await openRes(page, 'terre', 'minecraft:dirt');
  await page.getByTestId('resolution').click();
  await page.getByRole('dialog').getByRole('button', { name: '1024 × 1024' }).click();
  await page.getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.getByTestId('resolution')).toContainText('1024 × 1024');
  const ms = await page.evaluate(() => {
    const s = nxts.app();
    nxts.setApp({ brushId: 'classic', brushes: s.brushes.map((b: any) => (b.id === 'classic' ? { ...b, size: 60 } : b)) });
    const p = nxts.engine.tex, i = { pressure: 0.5, shift: false, alt: false, type: 'mouse' }, t = performance.now();
    nxts.tools.down(p, { x: 100, y: 100 }, i);
    for (let k = 1; k <= 60; k++) nxts.tools.move({ x: 100 + k * 13, y: 100 + k * 12 }, i);
    nxts.tools.up();
    return (performance.now() - t) / 60;
  });
  console.log(`1024 px : ${ms.toFixed(1)} ms par mouvement`);
  expect(ms).toBeLessThan(16);
});

test('hors ligne : l’application se rouvre sans réseau', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'setOffline ne couvre les service workers que dans Chromium');
  const ctx = await browser.newContext({ serviceWorkers: 'allow' }), page = await ctx.newPage();
  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(page.getByTestId('new-project')).toBeVisible();
  await page.waitForTimeout(500);
  await ctx.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('new-project')).toBeVisible();
  await ctx.close();
});

test('transformation, dégradé et symétrie', async ({ page }) => {
  await newProject(page);
  await openRes(page, 'terre', 'minecraft:dirt');
  await setBrush(page, { size: 1 });
  await page.getByRole('button', { name: 'Symétrie verticale' }).click();
  await draw2d(page, [2, 3], [4, 3]);
  await page.getByRole('button', { name: 'Symétrie verticale' }).click();
  for (const x of [2, 3, 4, 11, 12, 13]) expect(await px(page, DIRT, x, 3)).toEqual(RED);
  // Sélectionner la barre de gauche, la saisir, la glisser plus bas, puis appliquer.
  await page.keyboard.press('m');
  await draw2d(page, [2, 3], [4, 3]);
  await page.keyboard.press('t');
  if (await page.getByRole('button', { name: 'Saisir le calque' }).count()) await page.getByRole('button', { name: 'Saisir le calque' }).click();
  await expect(page.getByRole('button', { name: 'Appliquer' })).toBeVisible();
  await draw2d(page, [3, 3], [3, 9]);
  await page.getByRole('button', { name: 'Appliquer' }).click();
  await expect.poll(() => px(page, DIRT, 3, 9)).toEqual(RED);
  expect(await px(page, DIRT, 3, 3)).not.toEqual(RED);
  expect(await px(page, DIRT, 12, 3)).toEqual(RED);
  await page.keyboard.press('Control+z');
  expect(await px(page, DIRT, 3, 3)).toEqual(RED);
  await page.keyboard.press('Control+d');
  // Dégradé du rouge au bleu sur toute la largeur.
  await page.evaluate(() => nxts.setApp({ secondary: '#0000ff' }));
  await page.keyboard.press('d');
  await draw2d(page, [0, 8], [15, 8]);
  await expect.poll(async () => (await px(page, DIRT, 1, 8))[0]).toBeGreaterThan(200);
  expect((await px(page, DIRT, 14, 8))[2]).toBeGreaterThan(200);
});

test('glisser-déposer un pack, importer un dossier, détacher le panneau', async ({ page }, info) => {
  await newProject(page);
  await openRes(page, 'terre', 'minecraft:dirt');
  const data = Buffer.from(fakePack()).toString('base64');
  await page.evaluate((b64) => {
    const dt = new DataTransfer();
    dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'glisse.zip'));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, data);
  const dlg = page.getByRole('dialog');
  await expect(dlg).toContainText('glisse.zip');
  await dlg.getByRole('button', { name: /^Importer \d/ }).click();
  await expect.poll(() => page.evaluate((p) => nxts.engine.files.has(p), STONE)).toBe(true);
  // Un vrai dossier sur le disque.
  const dir = info.outputPath('dossier'), sub = join(dir, 'assets/minecraft/textures/block');
  mkdirSync(sub, { recursive: true });
  writeFileSync(join(sub, 'dossier.png'), tex(16, 16, () => [1, 2, 3, 255]));
  writeFileSync(join(dir, 'pack.mcmeta'), JSON.stringify({ pack: { pack_format: 34, description: 'D' } }));
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), action(page, 'Importer un dossier')]);
  await fc.setFiles(dir);
  await dlg.getByRole('button', { name: /^Importer \d/ }).click();
  await expect.poll(() => page.evaluate((p) => nxts.engine.files.has(p), `${B}dossier.png`)).toBe(true);
  await openRes(page, 'dossier', 'block/dossier');
  expect(await px(page, `${B}dossier.png`, 3, 3)).toEqual([1, 2, 3, 255]);
  // Panneau flottant déplacé par son en-tête, puis masqué et rouvert.
  const side = page.locator('.side'), a = (await side.boundingBox())!;
  await drag(page, [{ x: a.x + 30, y: a.y + 14 }, { x: a.x - 170, y: a.y + 64 }]);
  const b = (await side.boundingBox())!;
  expect(Math.round(a.x - b.x)).toBe(200);
  expect(Math.round(b.y - a.y)).toBe(50);
  await side.getByRole('button', { name: 'Fermer' }).click();
  await expect(side).toHaveCount(0);
  await page.getByRole('button', { name: 'Calques', exact: true }).click();
  await expect(side).toBeVisible();
  await action(page, 'Paramètres');
  await page.getByRole('button', { name: 'Remettre les panneaux à leur place' }).click();
  await page.keyboard.press('Escape');
  expect((await side.boundingBox())!.x).toBe(a.x);
});

test('estompe : mélange les couleurs en 2D et en 3D, annulable', async ({ page }) => {
  await newProject(page);
  await openRes(page, 'terre', 'minecraft:dirt');
  await setBrush(page, { size: 4 });
  await draw2d(page, [2, 2], [2, 13]);
  const h = await hash(page, DIRT), before = await px(page, DIRT, 7, 7);
  await page.getByRole('button', { name: 'Estompe (S)' }).click();
  await draw2d(page, [2, 7], [12, 7]);
  const after = await px(page, DIRT, 7, 7);
  expect(after[0] - after[2]).toBeGreaterThan(before[0] - before[2]);
  expect(after).not.toEqual(RED);
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)' }).click();
  expect(await hash(page, DIRT)).toBe(h);
  await drag(page, [await at3d(page, [16, 12, 4]), await at3d(page, [16, 4, 12])]);
  expect(await hash(page, DIRT)).not.toBe(h);
});

test('ajustements : aperçu, réinitialisation, une seule étape d’historique', async ({ page }) => {
  await newProject(page);
  await openRes(page, 'terre', 'minecraft:dirt');
  await setBrush(page, { size: 16 });
  await draw2d(page, [8, 8]);
  const h = await hash(page, DIRT);
  await page.getByRole('button', { name: 'Ajustements', exact: true }).click();
  const pop = page.getByRole('dialog', { name: 'Ajustements' });
  await pop.getByLabel('Teinte').fill('120');
  await expect.poll(async () => { const c = await px(page, DIRT, 8, 8); return c[1] > c[0]; }).toBe(true);
  await pop.getByRole('button', { name: 'Réinitialiser' }).click();
  expect(await hash(page, DIRT)).toBe(h);
  await pop.getByLabel('Luminosité').fill('0.5');
  await pop.getByLabel('Contraste').fill('1.2');
  await expect.poll(async () => (await px(page, DIRT, 8, 8))[0]).toBeLessThan(140);
  await pop.getByRole('button', { name: 'Fermer' }).click();
  expect(await hash(page, DIRT)).not.toBe(h);
  await page.keyboard.press('Control+z');
  expect(await hash(page, DIRT)).toBe(h);
});

test('couleurs : les cinq modes règlent la même couleur', async ({ page }) => {
  await newProject(page);
  await page.getByRole('button', { name: /^Couleur principale/ }).click();
  const pop = page.getByRole('dialog', { name: 'Couleurs' }), col = () => page.evaluate(() => nxts.app().primary);
  await pop.getByLabel('Code hexadécimal').fill('#102030');
  expect(await col()).toBe('#102030');
  await pop.getByLabel('Rouge, valeur').fill('255');
  expect(await col()).toBe('#ff2030');
  await expect(pop.getByLabel('Teinte, valeur')).toHaveValue('356');
  await pop.getByRole('tab', { name: 'Classique' }).click();
  const q = (await pop.locator('.sq').boundingBox())!;
  await page.mouse.click(q.x + q.width - 1, q.y + 1);
  expect((await col()).slice(0, 3)).toMatch(/#f[ef]/);
  await pop.getByRole('tab', { name: 'Disque' }).click();
  const w = (await pop.locator('.wheel').boundingBox())!;
  await page.mouse.click(w.x + w.width / 2, w.y + w.height - 9);
  const c = await col();
  expect(parseInt(c.slice(3, 5), 16)).toBeGreaterThan(200);
  expect(parseInt(c.slice(1, 3), 16)).toBeLessThan(40);
  await pop.getByRole('tab', { name: 'Harmonies' }).click();
  await pop.locator('.harm').first().getByRole('button').nth(1).click();
  expect(parseInt((await col()).slice(1, 3), 16)).toBeGreaterThan(200);
  await pop.getByRole('tab', { name: 'Palettes' }).click();
  await pop.getByRole('button', { name: 'Ajouter' }).click();
  expect(await page.evaluate(() => nxts.app().palette.length)).toBe(1);
});

test('sans WebGL : la 2D reste utilisable et les animations se jouent', async ({ page }) => {
  await page.addInitScript(() => { const g = HTMLCanvasElement.prototype.getContext as any; HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, k: string, ...a: unknown[]) { return k.startsWith('webgl') ? null : g.call(this, k, ...a); } as any; }); // eslint-disable-line @typescript-eslint/no-explicit-any
  await newProject(page);
  await expect(page.getByText('WebGL n’est pas disponible')).toBeVisible();
  await openRes(page, 'terre', 'minecraft:dirt');
  await setBrush(page, { size: 1 });
  await draw2d(page, [3, 3], [9, 3]);
  expect(await px(page, DIRT, 6, 3)).toEqual(RED);
  const t = await page.evaluate(() => { nxts.setApp({ playing: true }); return nxts.engine.tick; });
  await expect.poll(() => page.evaluate(() => nxts.engine.tick)).toBeGreaterThan(t + 5);
  // Three.js signale lui-même l'absence de WebGL dans la console : c'est le but de ce test.
  const l = errors.get(page)!;
  expect(l.every((e) => /WebGL/.test(e))).toBe(true);
  l.length = 0;
});
