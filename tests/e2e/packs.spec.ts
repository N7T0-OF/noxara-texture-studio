import { expect, test } from '@playwright/test';
import { zipSync } from 'fflate';
import { action, B, draw2d, hash, newProject, noErrors, openRes, pick, px, setBrush } from './helpers';
import { encodePNG } from '../../src/core/png';

declare const nxts: any; // eslint-disable-line @typescript-eslint/no-explicit-any
const DIRT = `${B}dirt.png`, j = (o: unknown) => new TextEncoder().encode(JSON.stringify(o));
const flat = (c: number[]) => { const d = new Uint8ClampedArray(1024); for (let i = 0; i < 1024; i += 4) d.set(c, i); return encodePNG({ w: 16, h: 16, data: d }); };
const pack = (name: string, f: Record<string, Uint8Array>) => ({ name, buffer: Buffer.from(zipSync({ 'pack.mcmeta': j({ pack: { pack_format: 34, description: name } }), ...f })) });
const files = (page: import('@playwright/test').Page) => page.evaluate(() => [...nxts.engine.files.keys()]);

test.beforeEach(async ({ page }) => { await newProject(page); });
test.afterEach(async ({ page }) => { await noErrors(page); });

test('changer de version : analyse, migration proposée, originaux et calques gardés', async ({ page }) => {
  await openRes(page, 'terre', 'minecraft:dirt');
  await setBrush(page, { size: 1 });
  await draw2d(page, [3, 3], [7, 3]);
  await openRes(page, 'magma', 'minecraft:magma_block');
  await draw2d(page, [3, 3], [5, 3]);
  const h = await hash(page, DIRT), n = await page.evaluate((p) => nxts.engine.docs.get(p).layers.length, DIRT);
  await page.evaluate(() => nxts.setApp({ dialog: 'vanilla' }));
  await page.getByTestId('version').selectOption('1.21.9');
  await page.getByRole('button', { name: 'Analyser le changement' }).click();
  const d = page.getByRole('dialog');
  await expect(d).toContainText('34 → 69');
  await expect(d).toContainText('mêmes pixels dans la nouvelle version');
  await expect(d).toContainText('N’existe plus dans cette version');
  expect(await page.evaluate(() => nxts.engine.rec.version)).toBe('1.21.1');
  await d.getByRole('button', { name: 'Passer en 1.21.9' }).click();
  await expect.poll(() => page.evaluate(() => nxts.engine.rec?.version)).toBe('1.21.9');
  await expect.poll(() => page.evaluate((p) => !!nxts.engine.rec?.tags[p]?.modified, `${B}short_dirt.png`)).toBe(true);
  await openRes(page, 'terre', 'minecraft:dirt');
  await expect.poll(() => page.evaluate(() => nxts.engine.tex)).toBe(`${B}short_dirt.png`);
  expect(await hash(page, `${B}short_dirt.png`)).toBe(h);
  expect(await page.evaluate((p) => nxts.engine.docs.get(p).layers.length, `${B}short_dirt.png`)).toBe(n);
  expect(await page.evaluate((p) => nxts.engine.rec.tags[p].modified, DIRT)).toBe(true);
  await page.evaluate(() => nxts.setApp({ dialog: 'settings' }));
  await expect(page.getByRole('dialog')).toContainText('Avant passage en 1.21.9');
});

test('deux packs : fichiers identiques reconnus, langues fusionnées, conflits choisis', async ({ page }) => {
  const red = flat([255, 0, 0, 255]), lang = 'assets/minecraft/lang/fr_fr.json';
  const bring = async (p: ReturnType<typeof pack>) => { await pick(page, () => action(page, 'Importer un pack, des images ou un projet'), p); };
  await bring(pack('un.zip', { [DIRT]: red, [lang]: j({ a: 'un', b: 'un' }), 'divers/notes.bin': new Uint8Array([1, 2, 3]) }));
  await page.getByRole('button', { name: /^Importer \d/ }).click();
  await expect.poll(() => files(page)).toContain('divers/notes.bin');
  await bring(pack('deux.zip', { [DIRT]: red, [lang]: j({ b: 'deux', c: 'deux' }), [`${B}stone.png`]: flat([0, 0, 255, 255]) }));
  const d = page.getByRole('dialog');
  await expect(d).toContainText('1 identique');
  await expect(d.getByLabel(`Action pour ${lang}`)).toHaveValue('merge');
  await page.getByRole('button', { name: /^Importer \d/ }).click();
  await expect.poll(() => files(page)).toContain(`${B}stone.png`);
  expect(await files(page)).toContain('divers/notes.bin');
  const merged = await page.evaluate(async (p) => { const db: IDBDatabase = await new Promise((ok) => { const r = indexedDB.open('noxara-texture-studio'); r.onsuccess = () => ok(r.result); }); return new Promise<string>((ok) => { const r = db.transaction('files').objectStore('files').get([nxts.engine.rec.id, p]); r.onsuccess = () => ok(new TextDecoder().decode(r.result.data)); }); }, lang);
  expect(JSON.parse(merged)).toEqual({ a: 'un', b: 'deux', c: 'deux' });
  await openRes(page, 'terre', 'minecraft:dirt');
  expect(await px(page, DIRT, 2, 2)).toEqual([255, 0, 0, 255]);
});

test('espaces de travail et raccourcis personnalisés, conservés après rechargement', async ({ page }) => {
  await page.getByRole('button', { name: 'Actions', exact: true }).click();
  await page.getByRole('button', { name: 'Préf.' }).click();
  await page.getByRole('button', { name: 'Animations', exact: true }).click();
  await expect.poll(() => page.evaluate(() => { const s = nxts.app(); return [s.view, s.timeline]; })).toEqual(['split', true]);
  await page.getByRole('button', { name: 'Actions', exact: true }).click();
  await page.getByRole('button', { name: 'Préf.' }).click();
  await page.getByLabel('Nom du nouvel espace').fill('Le mien');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await page.getByRole('button', { name: 'Dessin', exact: true }).click();
  await expect.poll(() => page.evaluate(() => nxts.app().view)).toBe('2d');
  await page.evaluate(() => nxts.setApp({ dialog: 'keys' }));
  await page.getByRole('button', { name: 'Raccourci de Outil : gomme' }).click();
  await page.keyboard.press('p');
  await expect(page.getByRole('button', { name: 'Raccourci de Outil : gomme' })).toHaveText('P');
  await page.reload();
  await page.getByRole('button', { name: /Essai/ }).first().click();
  await expect.poll(() => page.evaluate(() => nxts.app().screen)).toBe('editor');
  await page.keyboard.press('p');
  await expect.poll(() => page.evaluate(() => nxts.app().tool)).toBe('eraser');
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Ressource ou commande' }).fill('espace de travail 3d');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => nxts.app().view)).toBe('3d');
  await page.getByRole('button', { name: 'Actions', exact: true }).click();
  await page.getByRole('button', { name: 'Préf.' }).click();
  await page.getByRole('button', { name: 'Le mien', exact: true }).click();
  await expect.poll(() => page.evaluate(() => nxts.app().view)).toBe('split');
});
