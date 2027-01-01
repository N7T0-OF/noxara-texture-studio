import { expect, test, type Browser, type Page } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { B, action, draw2d, mockMojang, newProject, openRes, px, setBrush, start } from './helpers';
declare const nxts: any; // eslint-disable-line @typescript-eslint/no-explicit-any

const DIRT = `${B}dirt.png`, RED = [255, 0, 0, 255], KIT = 'AppleWebKit/605.1.15 (KHTML, like Gecko)', version = JSON.parse(readFileSync('package.json', 'utf8')).version as string;
/** Joue le rôle du navigateur : propose l'installation, puis répond à la place de la personne. */
const offer = (page: Page, outcome: 'accepted' | 'dismissed') => page.evaluate((outcome) => { const e = new Event('beforeinstallprompt', { cancelable: true }); Object.assign(e, { prompt: async () => { (window as any).asked = true; }, userChoice: Promise.resolve({ outcome }) }); dispatchEvent(e); }, outcome);

test('installer : annulation, puis confirmation par le navigateur', async ({ page }) => {
  await start(page);
  // Le vrai navigateur peut aussi proposer l'installation ; l'événement du test le remplace.
  await offer(page, 'dismissed');
  await page.getByTestId('install').click();
  const d = page.getByRole('dialog', { name: 'Installer Noxara Texture Studio' });
  await expect(d).toContainText('Accède à ton atelier de création Minecraft directement depuis ton appareil.');
  await d.getByTestId('install-go').click();
  await expect(page.getByText('Installation annulée', { exact: false })).toBeVisible();
  expect(await page.evaluate(() => (window as any).asked)).toBe(true);
  await offer(page, 'accepted');
  await d.getByTestId('install-go').click();
  await expect(d.getByTestId('install-go')).toHaveText('Installation…');
  await expect(page.getByText('est installé sur cet appareil')).toHaveCount(0); // accepté n'est pas installé
  await page.evaluate(() => dispatchEvent(new Event('appinstalled')));
  await expect(page.getByText('est installé sur cet appareil')).toBeVisible();
  await expect(page.getByTestId('installed')).toHaveText('Application installée');
  await expect(page.getByTestId('install')).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('installed')).toBeVisible();
  // Désinstallée : le navigateur propose de nouveau.
  await offer(page, 'accepted');
  await expect(page.getByTestId('install')).toBeVisible();
});
test('le bouton est aussi dans les paramètres et le menu Actions', async ({ page }) => {
  await newProject(page);
  await action(page, 'Installer Noxara Texture Studio');
  await expect(page.getByRole('dialog', { name: 'Installer Noxara Texture Studio' })).toBeVisible();
  await page.keyboard.press('Escape');
  await action(page, 'Paramètres et stockage');
  await expect(page.getByRole('dialog', { name: 'Paramètres et stockage' }).getByTestId('install')).toBeVisible();
});
for (const [name, userAgent, touch, where, text] of [
  ['iPhone', `Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) ${KIT} Version/26.0 Mobile/15E148 Safari/604.1`, 5, 'Sur iPhone', 'Sur l’écran d’accueil'],
  ['iPad', `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${KIT} Version/26.0 Safari/605.1.15`, 5, 'Sur iPad', 'Sur l’écran d’accueil'],
  ['Mac', `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${KIT} Version/26.0 Safari/605.1.15`, 0, 'Dans Safari sur Mac', 'Ajouter au Dock'],
  ['Firefox Windows', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:150.0) Gecko/20100101 Firefox/150.0', 0, 'Dans Firefox sur Windows', 'applications web'],
  ['Android', 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Mobile Safari/537.36', 5, 'Sur Android', 'Installer l’application'],
] as const) test(`marche à suivre : ${name}`, async ({ browser }) => {
  const ctx = await browser.newContext({ userAgent, viewport: name === 'iPhone' || name === 'Android' ? { width: 393, height: 760 } : { width: 1180, height: 820 } }), page = await ctx.newPage();
  await page.addInitScript((n) => Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => n }), touch);
  await start(page);
  await page.getByTestId('install').click();
  const d = page.getByRole('dialog', { name: 'Installer Noxara Texture Studio' });
  await expect(d.getByRole('heading', { name: where })).toBeVisible();
  await expect(d).toContainText(text);
  await expect(d.getByTestId('install-go')).toHaveCount(0); // pas de faux bouton
  await expect(d.getByText('ne voit pas les projets de ce navigateur')).toHaveCount(['iPhone', 'iPad', 'Mac'].includes(name) ? 1 : 0);
  expect(await d.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/install-${name}.png` });
  await ctx.close();
});
test('dans sa propre fenêtre, aucun bouton d’installation', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  await start(page);
  await expect(page.getByTestId('new-project')).toBeVisible();
  await expect(page.getByTestId('install')).toHaveCount(0);
  await expect(page.getByTestId('installed')).toHaveCount(0);
});
test('raccourcis de l’icône', async ({ page }) => {
  await newProject(page, 'À reprendre');
  await page.goto('./?action=reprendre');
  await expect(page.getByTestId('save-state')).toContainText('1.21.1');
  expect(new URL(page.url()).search).toBe('');
  await page.goto('./?action=nouveau');
  await expect(page.getByRole('dialog', { name: 'Nouveau projet' })).toBeVisible();
});
test('manifeste : icônes et aperçus aux dimensions annoncées', async ({ page }) => {
  await mockMojang(page);
  await page.goto('./');
  const bad = await page.evaluate(async () => {
    const m = await (await fetch('./manifest.webmanifest')).json(), out: string[] = [];
    for (const i of [...m.icons, ...m.screenshots, ...m.shortcuts.flatMap((s: any) => s.icons)]) { const b = await createImageBitmap(await (await fetch(i.src)).blob()); if (`${b.width}x${b.height}` !== i.sizes) out.push(`${i.src} ${b.width}x${b.height}`); }
    if (!m.icons.some((i: any) => i.purpose === 'maskable') || m.display !== 'standalone') out.push('champs');
    return out;
  });
  expect(bad).toEqual([]);
});

/** Sert le site construit, et sait publier une version suivante comme le ferait GitHub Pages. */
async function site() {
  const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
  const old = new Map<string, Buffer>(readdirSync('dist', { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => { const p = join(e.parentPath, e.name); return [p.slice(5).replaceAll('\\', '/'), readFileSync(p)]; }));
  const main = [...old.keys()].find((f) => /^assets\/index-.*\.js$/.test(f))!, next = new Map<string, Buffer>();
  for (const [f, b] of old) next.set(f === main ? 'assets/index-SUIVANTE.js' : f, /\.(js|html)$/.test(f) && !f.includes('three') ? Buffer.from(b.toString().replaceAll(main, 'assets/index-SUIVANTE.js').replaceAll(version, '9.9.9').replace(/BUILD = '\w+'/, "BUILD = 'suivante'")) : b);
  let now = old, stale = false;
  const server: Server = createServer((q, r) => { const f = new URL(q.url!, 'http://x').pathname.replace(/^\/studio\//, '') || 'index.html', b = (stale && f === 'index.html' ? old : now).get(f); r.writeHead(b ? 200 : 404, { 'content-type': TYPES[extname(f)] ?? 'text/plain' }).end(b); });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  return { url: `http://localhost:${(server.address() as AddressInfo).port}/studio/`, publish: (o: { stale?: boolean } = {}) => { now = next; stale = !!o.stale; }, close: () => { server.closeAllConnections(); server.close(); } };
}
/** Avec un service worker, Firefox et WebKit ne laissent pas Playwright simuler le réseau : la page simule elle-même la liste de Mojang. */
const windowFor = async (browser: Browser, baseURL: string) => {
  const ctx = await browser.newContext({ serviceWorkers: 'allow', baseURL, viewport: { width: 1366, height: 900 } });
  await ctx.addInitScript(() => { const real = window.fetch; window.fetch = async (u, o) => String(u).includes('version_manifest') ? Response.json({ latest: { release: '1.21.1' }, versions: [{ id: '1.21.1', type: 'release', url: 'https://piston-meta.mojang.com/v1/packages/x/1.21.1.json', releaseTime: '2024-08-08T12:00:00+00:00', sha1: 'x' }] }) : real(u, o); });
  return ctx;
};
const ready = (page: Page) => page.evaluate(async () => { await navigator.serviceWorker.ready; if (!navigator.serviceWorker.controller) await new Promise((ok) => navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true })); });
const look = (page: Page) => page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())!.update().catch(() => undefined); });

test('mise à jour proposée, travail et réglages conservés', async ({ browser }) => {
  const s = await site(), ctx = await windowFor(browser, s.url), page = await ctx.newPage();
  await newProject(page, 'Gardé');
  await ready(page);
  await openRes(page, 'terre', 'minecraft:dirt');
  await setBrush(page, { size: 1 });
  await draw2d(page, [3, 3]);
  await page.evaluate(() => nxts.setApp({ leftHanded: true, bg: '#87b5e8' }));
  const other = await ctx.newPage();
  await other.goto('./');
  // L'hébergeur sert encore l'ancienne page : rien ne doit être proposé.
  s.publish({ stale: true });
  await look(page);
  await page.waitForTimeout(800);
  await expect(page.getByTestId('update')).toHaveCount(0);
  s.publish();
  await look(page);
  await expect(page.getByTestId('update')).toContainText('version 9.9.9');
  await draw2d(page, [5, 5]);
  // Recharger sans accepter garde l'ancienne version entière.
  await page.getByRole('button', { name: 'Plus tard' }).click();
  await expect(page.getByTestId('update')).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('update')).toBeVisible();
  expect(await page.evaluate(() => [...document.scripts].some((k) => k.src.includes('SUIVANTE')))).toBe(false);
  await page.getByTestId('project').getByRole('button', { name: 'Ouvrir Gardé' }).click();
  await expect(page.getByTestId('save-state')).toContainText('1.21.1');
  await page.getByRole('button', { name: 'Mettre à jour maintenant' }).click();
  await expect(page.getByText('Noxara est à jour : version 9.9.9.')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('save-state')).toContainText('1.21.1');
  await openRes(page, 'terre', 'minecraft:dirt');
  expect(await px(page, DIRT, 3, 3)).toEqual(RED);
  expect(await px(page, DIRT, 5, 5)).toEqual(RED);
  expect(await page.evaluate(() => [nxts.app().leftHanded, nxts.app().bg])).toEqual([true, '#87b5e8']);
  expect(await page.evaluate(() => caches.keys())).toEqual(['nxts-app-suivante']);
  // L'autre fenêtre ne reste pas sur des fichiers disparus : elle suit, ou propose de recharger.
  await expect.poll(async () => (await other.getByTestId('update').count()) > 0 || (await other.evaluate(() => [...document.scripts].some((k) => k.src.includes('SUIVANTE'))))).toBe(true);
  await ctx.close();
  s.close();
});
test('hors connexion : le projet s’ouvre, se dessine et s’enregistre', async ({ browser }) => {
  const s = await site(), ctx = await windowFor(browser, s.url), page = await ctx.newPage();
  await newProject(page, 'Train');
  await ready(page);
  s.close(); // plus de serveur : même effet qu'un réseau coupé, dans tous les navigateurs
  await page.reload();
  await page.getByTestId('project').getByRole('button', { name: 'Ouvrir Train' }).click();
  await expect(page.getByTestId('save-state')).toContainText('1.21.1');
  await openRes(page, 'terre', 'minecraft:dirt');
  await page.evaluate(() => nxts.setApp({ view: 'split', colorOpen: false }));
  await setBrush(page, { size: 1 });
  await draw2d(page, [4, 4]);
  await page.evaluate(() => nxts.engine.flush());
  await page.reload();
  await page.getByTestId('project').getByRole('button', { name: 'Ouvrir Train' }).click();
  await expect(page.getByTestId('save-state')).toContainText('1.21.1');
  await openRes(page, 'terre', 'minecraft:dirt');
  expect(await px(page, DIRT, 4, 4)).toEqual(RED);
  // Cache vidé par l'appareil et pas de réseau : un écran clair, pas une erreur du navigateur.
  await page.evaluate(async () => { for (const k of await caches.keys()) await caches.delete(k); });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Vous êtes hors connexion' })).toBeVisible();
  await ctx.close();
});
