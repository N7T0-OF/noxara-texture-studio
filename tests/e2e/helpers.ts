import { expect, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { unzipSync, zipSync } from 'fflate';
import { fakeFiles, fakeJar } from '../fixture';

/* L'objet `nxts` exposé par src/main.tsx. Il sert à lire les pixels ; les actions passent par l'interface. */
declare const nxts: any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Pt = { x: number; y: number };

const jar = Buffer.from(fakeJar());
/** Une version suivante inventée : une texture déplacée, une autre retirée, un modèle parent supprimé. */
const makeNext = () => { const f = fakeFiles({ id: '1.21.9', name: '1.21.9', pack_version: { resource: 69, data: 88 } }), M = 'assets/minecraft/models/block/'; f[`${B0}short_dirt.png`] = f[`${B0}dirt.png`]; delete f[`${B0}dirt.png`]; delete f[`${B0}magma.png`]; for (const k of Object.keys(f)) if (k.endsWith('.json')) f[k] = Buffer.from(Buffer.from(f[k]).toString().replace(/"all":"(minecraft:)?block\/dirt"/, '"all":"minecraft:block/short_dirt"').replace('"bottom":"block/dirt"', '"bottom":"block/short_dirt"')); delete f[`${M}oak_fence_side.json`]; return Buffer.from(zipSync(f)); };
// Une seule archive par processus : elle contient l'heure, donc deux fabrications n'ont pas la même empreinte.
let nextJar: Buffer | undefined;
const next = () => (nextJar ??= Buffer.from(makeNext()));
const B0 = 'assets/minecraft/textures/block/';
export const B = 'assets/minecraft/textures/block/';
export const errors = new WeakMap<Page, string[]>();

/** Aucun test ne touche les serveurs de Mojang : manifeste, version et client sont simulés. */
export async function mockMojang(page: Page) {
  const sha1 = createHash('sha1').update(jar).digest('hex'), cors = { 'access-control-allow-origin': '*' };
  await page.context().route(/^https?:\/\/(?!localhost)/, (r) => {
    const u = r.request().url();
    if (u.includes('version_manifest')) return r.fulfill({ headers: cors, json: { latest: { release: '1.21.1' }, versions: ['1.21.1', '1.21.9'].map((id) => ({ id, type: 'release', url: `https://piston-meta.mojang.com/v1/packages/x/${id}.json`, releaseTime: '2024-08-08T12:00:00+00:00', sha1: 'x' })) } });
    if (u.endsWith('/1.21.1.json')) return r.fulfill({ headers: cors, json: { downloads: { client: { url: 'https://piston-data.mojang.com/v1/objects/x/client.jar', size: jar.length, sha1 } } } });
    if (u.endsWith('/1.21.9.json')) { const j = next(); return r.fulfill({ headers: cors, json: { downloads: { client: { url: 'https://piston-data.mojang.com/v1/objects/x/next.jar', size: j.length, sha1: createHash('sha1').update(j).digest('hex') } } } }); }
    if (u.endsWith('next.jar')) return r.fulfill({ headers: { ...cors, 'content-type': 'application/java-archive' }, body: next() });
    if (u.endsWith('client.jar')) return r.fulfill({ headers: { ...cors, 'content-type': 'application/java-archive' }, body: jar });
    return r.abort();
  });
}
export async function start(page: Page) {
  const list: string[] = [];
  errors.set(page, list);
  page.on('pageerror', (e) => list.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') list.push(m.text()); });
  await mockMojang(page);
  await page.goto('./');
}
/** Crée un projet avec le faux client fourni comme fichier local. */
export async function newProject(page: Page, name = 'Essai') {
  await start(page);
  await page.getByTestId('new-project').click();
  await expect(page.getByTestId('version')).toHaveValue('1.21.1');
  await pick(page, () => page.getByRole('button', { name: 'Utiliser un .jar ou un .zip local' }).click(), { name: 'client.jar', buffer: jar });
  await expect(page.getByTestId('version').locator('option', { hasText: 'déjà chargée' })).toHaveCount(1);
  await page.getByLabel('Nom', { exact: true }).fill(name);
  await page.getByTestId('create').click();
  await expect(page.getByTestId('save-state')).toContainText('1.21.1', { timeout: 15_000 });
  await page.evaluate(() => nxts.setApp({ view: 'split', colorOpen: false }));
}
/** Choisit une entrée du panneau Actions. */
export async function action(page: Page, name: string) {
  await page.getByRole('button', { name: 'Actions', exact: true }).click();
  const p = page.getByRole('dialog', { name: 'Actions' }), b = p.getByRole('button', { name });
  for (const t of ['Ajouter', 'Toile', 'Partager', 'Préf.', 'Aide']) { await p.getByRole('button', { name: t, exact: true }).click(); if (await b.count()) break; }
  await b.first().click();
}
export async function pick(page: Page, click: () => Promise<void>, ...files: { name: string; buffer: Buffer }[]) {
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), click()]);
  await fc.setFiles(files.map((f) => ({ mimeType: 'application/octet-stream', ...f })));
}
/** Ouvre une ressource en la cherchant dans la bibliothèque. */
export async function openRes(page: Page, search: string, id: string) {
  const tab = page.getByRole('tab', { name: 'Bibliothèque' });
  if (await tab.count()) await tab.click(); else await page.getByRole('button', { name: 'Bibliothèque', exact: true }).click();
  await page.getByLabel('Rechercher une ressource').fill(search);
  await page.getByTestId('library-list').getByRole('button').filter({ hasText: id }).first().click();
  await expect(page.getByTestId('layer').first()).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!nxts.engine.doc && nxts.engine.model.quads.length > 0)).toBe(true);
}
export const setBrush = (page: Page, p: object, color = '#ff0000') => page.evaluate(([p, color]) => { const s = nxts.app(); nxts.setApp({ primary: color, tool: 'brush', brushId: 'pixel', brushes: s.brushes.map((b: any) => (b.id === 'pixel' ? { ...b, ...(p as object) } : b)) }); }, [p, color] as const);
/** Pixel du résultat composé, tel qu'il sera exporté. */
export const px = (page: Page, path: string, x: number, y: number) => page.evaluate(async ([p, x, y]) => { await nxts.engine.loadTexture(p); const b = nxts.engine.display(p); return [...b.data.slice(((y as number) * b.w + (x as number)) * 4, ((y as number) * b.w + (x as number)) * 4 + 4)] as number[]; }, [path, x, y] as const);
export const hash = (page: Page, path: string) => page.evaluate((p) => { const b = nxts.engine.display(p); let h = b.w * 31 + b.h; for (const v of b.data) h = (Math.imul(h, 31) + v) | 0; return h; }, path);
/** Position à l'écran du centre d'un texel de la vue 2D. */
export async function at2d(page: Page, x: number, y: number): Promise<Pt> {
  const r = (await page.getByTestId('view2d').boundingBox())!, p = await page.evaluate(([x, y]) => nxts.view2d.toScreen(x + 0.5, y + 0.5), [x, y] as const);
  return { x: r.x + p.x, y: r.y + p.y };
}
/** Position à l'écran d'un point 3D du modèle. */
export async function at3d(page: Page, p: [number, number, number]): Promise<Pt> {
  const r = (await page.getByTestId('view3d').boundingBox())!, q = await page.evaluate((p) => nxts.view3d.project(p), p);
  return { x: r.x + q.x, y: r.y + q.y };
}
export async function drag(page: Page, pts: Pt[], steps = 8) {
  await page.mouse.move(pts[0].x, pts[0].y);
  await page.mouse.down();
  for (const p of pts.slice(1)) await page.mouse.move(p.x, p.y, { steps });
  await page.mouse.up();
}
export const draw2d = async (page: Page, ...t: [number, number][]) => drag(page, await Promise.all(t.map(([x, y]) => at2d(page, x, y))));
export const saved = (page: Page) => expect(page.getByTestId('save-state')).toContainText('Enregistré');
export async function download(page: Page, click: () => Promise<void>) {
  const [d] = await Promise.all([page.waitForEvent('download'), click()]);
  const out = { name: d.suggestedFilename(), bytes: readFileSync((await d.path())!) };
  // L'export du pack se termine par les consignes d'installation.
  if (out.name.endsWith('.zip')) await page.getByRole('dialog', { name: 'Pack téléchargé' }).getByRole('button', { name: 'Terminé' }).click();
  return out;
}
export const unzip = (b: Uint8Array) => unzipSync(new Uint8Array(b));
export const noErrors = (page: Page) => expect(errors.get(page) ?? []).toEqual([]);
