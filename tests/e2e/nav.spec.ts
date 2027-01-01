import { expect, test } from '@playwright/test';
import { action, B, download, draw2d, hash, newProject, noErrors, openRes, px, saved, setBrush, unzip } from './helpers';

declare const nxts: any; // eslint-disable-line @typescript-eslint/no-explicit-any
const DIRT = `${B}dirt.png`, STONE = `${B}stone.png`, RED = [255, 0, 0, 255];
const name = (page: import('@playwright/test').Page) => page.evaluate(() => nxts.engine.res?.key);

test.beforeEach(async ({ page }) => { await newProject(page); await openRes(page, 'terre', 'minecraft:dirt'); await setBrush(page, { size: 1 }); await page.evaluate(() => nxts.setApp({ libQ: '' })); });
test.afterEach(async ({ page }) => { await noErrors(page); });

test('précédent et suivant au clavier et au bouton, sans encombrer l’arborescence', async ({ page }) => {
  const start = await name(page), open = await page.evaluate(() => nxts.engine.rec.open.length);
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => name(page)).not.toBe(start);
  const second = await name(page);
  await page.getByRole('button', { name: /Ressource suivante/ }).click();
  await expect.poll(() => name(page)).not.toBe(second);
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(150);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => name(page)).toBe(start);
  expect(await page.evaluate(() => nxts.engine.rec.open.length)).toBeLessThanOrEqual(open + 1);
});

test('recherche rapide, favoris, récents, grille et pastilles', async ({ page }) => {
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Ressource ou commande' }).fill('pierre');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect.poll(() => name(page)).toBe('block:minecraft:stone');
  await page.getByRole('button', { name: 'Ajouter aux favoris' }).click();
  await page.getByRole('tab', { name: 'Bibliothèque' }).click();
  await page.getByRole('button', { name: /^Favoris/ }).click();
  await expect(page.getByTestId('library-list').getByRole('button')).toHaveCount(1);
  await page.getByRole('button', { name: 'Récents' }).click();
  await expect(page.getByTestId('library-list').getByRole('button').first()).toContainText('minecraft:stone');
  await page.getByRole('button', { name: 'Grille', exact: true }).click();
  await expect(page.locator('.cell').first()).toBeVisible();
  await draw2d(page, [3, 3], [5, 3]);
  await page.getByRole('button', { name: 'Modifiés' }).click();
  await expect(page.locator('.cell.on .dot')).toHaveCount(1);
  // Commande par la recherche rapide.
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Ressource ou commande' }).fill('studio 2d');
  await page.getByRole('option', { name: /Studio 2D/ }).click();
  expect(await page.evaluate(() => nxts.app().view)).toBe('2d');
  // Les favoris survivent au rechargement.
  await saved(page);
  await page.reload();
  await page.getByTestId('project').getByRole('button', { name: /^Ouvrir/ }).click();
  await expect(page.getByRole('button', { name: 'Retirer des favoris' })).toBeVisible();
});

test('copier un calque vers un autre bloc, puis l’appliquer à plusieurs en une étape', async ({ page }) => {
  await page.getByRole('button', { name: 'Nouveau calque' }).click();
  await draw2d(page, [3, 3], [8, 3]);
  await page.getByTestId('layer').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Copier le calque' }).click();
  await openRes(page, 'pierre', 'minecraft:stone');
  const stone = await hash(page, STONE);
  await page.getByTestId('layer').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Coller le calque' }).click();
  expect(await px(page, STONE, 5, 3)).toEqual(RED);
  await expect(page.getByTestId('layer')).toHaveCount(3);
  await page.keyboard.press('Control+z');
  expect(await hash(page, STONE)).toBe(stone);
  // Sélection multiple depuis la terre.
  await openRes(page, 'terre', 'minecraft:dirt');
  await page.getByRole('tab', { name: 'Bibliothèque' }).click();
  await page.getByLabel('Rechercher une ressource').fill('');
  await page.evaluate(() => nxts.setApp({ libCat: 'blocks' }));
  await page.getByRole('button', { name: 'Sélectionner plusieurs ressources' }).click();
  await page.getByRole('button', { name: /^Tout \(/ }).click();
  await page.getByRole('button', { name: 'Appliquer…' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Appliquer à/ }).click();
  await expect.poll(() => page.evaluate(() => nxts.app().busy)).toBeNull();
  await expect.poll(() => px(page, STONE, 5, 3)).toEqual(RED);
  await page.keyboard.press('Control+z');
  await expect.poll(() => hash(page, STONE)).toBe(stone);
  expect(await px(page, DIRT, 5, 3)).toEqual(RED);
});

test('versions d’une texture : garder, comparer, restaurer', async ({ page }) => {
  await draw2d(page, [3, 3], [8, 3]);
  const kept = await hash(page, DIRT);
  await page.getByRole('tab', { name: 'Historique' }).click();
  await page.getByRole('button', { name: 'Garder', exact: true }).click();
  await expect(page.locator('.ver')).toHaveCount(1);
  await draw2d(page, [3, 9], [8, 9]);
  expect(await hash(page, DIRT)).not.toBe(kept);
  await saved(page);
  await page.reload();
  await page.getByTestId('project').getByRole('button', { name: /^Ouvrir/ }).click();
  await page.getByRole('tab', { name: 'Historique' }).click();
  await page.locator('.ver').filter({ hasText: 'Version gardée' }).click();
  await page.getByRole('button', { name: 'Restaurer' }).click();
  await expect.poll(() => hash(page, DIRT)).toBe(kept);
  await page.keyboard.press('Control+z');
  expect(await hash(page, DIRT)).not.toBe(kept);
});

test('sauvegarde complète : restaurée dans un nouveau projet, l’actuel reste intact', async ({ page }) => {
  await draw2d(page, [3, 3], [8, 3]);
  await saved(page);
  await action(page, 'Paramètres et stockage');
  await page.getByRole('button', { name: /^Sauvegarder/ }).click();
  await expect(page.getByRole('button', { name: 'Restaurer' })).toHaveCount(1);
  await page.keyboard.press('Escape');
  await draw2d(page, [3, 9], [8, 9]);
  await saved(page);
  const id = await page.evaluate(() => nxts.engine.rec.id);
  await action(page, 'Paramètres et stockage');
  await page.getByRole('button', { name: 'Restaurer' }).click();
  await expect.poll(() => page.evaluate(() => nxts.engine.rec?.id)).not.toBe(id);
  await expect.poll(() => page.evaluate(() => !!nxts.engine.doc)).toBe(true);
  expect(await px(page, DIRT, 5, 3)).toEqual(RED);
  expect(await px(page, DIRT, 5, 9)).not.toEqual(RED);
  await page.getByRole('button', { name: 'Galerie' }).click();
  await expect(page.getByTestId('project')).toHaveCount(2);
});

test('export d’une sélection, et installation directe relue après écriture', async ({ page, browserName }) => {
  await draw2d(page, [3, 3], [8, 3]);
  await openRes(page, 'pierre', 'minecraft:stone');
  await draw2d(page, [3, 3], [8, 3]);
  await page.evaluate(() => nxts.setApp({ picked: ['block:minecraft:stone'], tab: 'library' }));
  await page.getByRole('button', { name: 'Exporter', exact: true }).click();
  const z = unzip((await download(page, () => page.getByTestId('export-zip').click())).bytes);
  expect(z[STONE]).toBeDefined();
  expect(z[DIRT]).toBeUndefined();
  if (browserName !== 'chromium') return;
  // Un vrai dossier du navigateur tient lieu de resourcepacks ; seul le sélecteur système est remplacé.
  await page.evaluate(() => { (window as any).showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('resourcepacks', { create: true }); });
  await page.keyboard.press('Control+e');
  await page.getByTestId('install').click();
  await expect(page.getByRole('dialog', { name: 'Pack installé' })).toContainText('relu pour vérification');
  const f = await page.evaluate(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('resourcepacks'), h = await d.getFileHandle('Essai.zip'); return [...new Uint8Array(await (await h.getFile()).arrayBuffer())]; });
  const w = unzip(new Uint8Array(f));
  expect(w[STONE]).toBeDefined();
  expect(w[DIRT]).toBeDefined();
  // Le dossier est retenu ; un fichier étranger du même nom n'est pas écrasé sans accord.
  await page.getByRole('button', { name: 'Terminé' }).click();
  await page.evaluate(async () => { nxts.engine.rec.name = 'Autre'; const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('resourcepacks'), h = await d.getFileHandle('Autre.zip', { create: true }), s = await h.createWritable(); await s.write('mien'); await s.close(); });
  await page.keyboard.press('Control+e');
  await page.getByTestId('install').click();
  await expect(page.getByRole('dialog', { name: /Remplacer Autre\.zip/ })).toBeVisible();
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  expect(await page.evaluate(async () => (await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('resourcepacks')).getFileHandle('Autre.zip')).getFile()).text())).toBe('mien');
});
