import { expect, test, type Page } from '@playwright/test';
import { at2d, B, hash, newProject, noErrors, openRes, px, saved, setBrush } from './helpers';

declare const nxts: any; // eslint-disable-line @typescript-eslint/no-explicit-any
const DIRT = `${B}dirt.png`, RED = [255, 0, 0, 255];
type P = { id: number; x: number; y: number; type?: string; pressure?: number };

/** Envoie de vrais Pointer Events : seule façon de simuler stylet et multitouch dans tous les moteurs. */
const fire = (page: Page, kind: string, sel: string, pts: P[]) => page.evaluate(([kind, sel, pts]) => {
  const el = document.querySelector(sel)!;
  for (const p of pts) el.dispatchEvent(new PointerEvent(kind, { pointerId: p.id, clientX: p.x, clientY: p.y, pointerType: p.type ?? 'touch', pressure: p.pressure ?? 0.5, isPrimary: p.id === 11, button: kind === 'pointermove' ? -1 : 0, buttons: kind === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true }));
}, [kind, sel, pts] as const);
const V2 = '[data-testid=view2d]', V3 = '[data-testid=view3d]';
async function swipe(page: Page, a: [number, number], b: [number, number], type = 'touch', pressure = 0.5, id = 11) {
  const p = await at2d(page, ...a), q = await at2d(page, ...b);
  await fire(page, 'pointerdown', V2, [{ id, ...p, type, pressure }]);
  for (let i = 1; i <= 8; i++) await fire(page, 'pointermove', V2, [{ id, x: p.x + ((q.x - p.x) * i) / 8, y: p.y + ((q.y - p.y) * i) / 8, type, pressure }]);
  await fire(page, 'pointerup', V2, [{ id, ...q, type }]);
}
async function ready(page: Page) {
  await newProject(page);
  await openRes(page, 'terre', 'minecraft:dirt');
  await page.evaluate(() => nxts.setApp({ panelOpen: false }));
  await setBrush(page, { size: 1 });
  await page.waitForTimeout(200);
}
test.afterEach(async ({ page }) => { await noErrors(page); });

test('rien ne déborde de l’écran', async ({ page }) => {
  await ready(page);
  const over = () => page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight]);
  expect(await over()).toEqual([0, 0]);
  const cut = () => page.evaluate(() => [...document.querySelectorAll('.top button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1); }).length);
  expect(await cut()).toBe(0);
  for (const v of ['2d', '3d', 'split']) { await page.evaluate((v) => nxts.setApp({ view: v }), v); expect(await over()).toEqual([0, 0]); }
  await page.evaluate(() => nxts.setApp({ panelOpen: true }));
  const side = (await page.locator('.side').boundingBox())!;
  expect(side.x + side.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
  await page.getByTestId('resolution').evaluate((b: HTMLElement) => b.click());
  const dlg = (await page.getByRole('dialog').boundingBox())!;
  expect(dlg.y).toBeGreaterThanOrEqual(0);
  expect(dlg.y + dlg.height).toBeLessThanOrEqual(page.viewportSize()!.height + 1);
});

test('dessin au doigt, puis annulation à deux doigts et rétablissement à trois', async ({ page }) => {
  await ready(page);
  const h = await hash(page, DIRT);
  await swipe(page, [2, 6], [12, 6]);
  expect(await px(page, DIRT, 7, 6)).toEqual(RED);
  const c = await at2d(page, 8, 8), f = (n: number) => Array.from({ length: n }, (_, i) => ({ id: 20 + i, x: c.x + i * 30, y: c.y }));
  await fire(page, 'pointerdown', V2, f(2));
  await fire(page, 'pointerup', V2, f(2));
  await expect.poll(() => hash(page, DIRT)).toBe(h);
  await fire(page, 'pointerdown', V2, f(3));
  await fire(page, 'pointerup', V2, f(3));
  await expect.poll(() => px(page, DIRT, 7, 6)).toEqual(RED);
  await saved(page);
});

test('pincer agrandit sans dessiner', async ({ page }) => {
  await ready(page);
  const h = await hash(page, DIRT), z = await page.evaluate(() => nxts.view2d.scale), c = await at2d(page, 8, 8);
  await fire(page, 'pointerdown', V2, [{ id: 11, x: c.x - 20, y: c.y }, { id: 12, x: c.x + 20, y: c.y }]);
  for (let i = 1; i <= 6; i++) { await fire(page, 'pointermove', V2, [{ id: 11, x: c.x - 20 - i * 8, y: c.y }, { id: 12, x: c.x + 20 + i * 8, y: c.y }]); }
  await fire(page, 'pointerup', V2, [{ id: 11, x: c.x - 68, y: c.y }, { id: 12, x: c.x + 68, y: c.y }]);
  expect(await page.evaluate(() => nxts.view2d.scale)).toBeGreaterThan(z * 1.8);
  expect(await hash(page, DIRT)).toBe(h);
});

test('stylet : la pression règle l’opacité, la paume et le doigt ne dessinent plus', async ({ page }) => {
  await ready(page);
  await setBrush(page, { size: 1, pressureOpacity: true, pressureSize: false });
  const base = await px(page, DIRT, 6, 3);
  await swipe(page, [2, 3], [12, 3], 'pen', 0.25);
  await swipe(page, [2, 9], [12, 9], 'pen', 1);
  const soft = await px(page, DIRT, 6, 3);
  expect(await px(page, DIRT, 6, 9)).toEqual(RED);
  expect(soft).not.toEqual(base);
  expect(soft).not.toEqual(RED);
  const h = await hash(page, DIRT);
  await swipe(page, [2, 13], [12, 13], 'touch');
  expect(await hash(page, DIRT)).toBe(h);
  // Paume posée pendant un trait au stylet.
  await page.evaluate(() => nxts.view2d.fit());
  const a = await at2d(page, 3, 14), b = await at2d(page, 9, 14);
  await fire(page, 'pointerdown', V2, [{ id: 11, ...a, type: 'pen', pressure: 1 }]);
  await fire(page, 'pointerdown', V2, [{ id: 40, x: a.x + 60, y: a.y + 30 }]);
  await fire(page, 'pointermove', V2, [{ id: 11, ...b, type: 'pen', pressure: 1 }]);
  await fire(page, 'pointerup', V2, [{ id: 40, x: a.x + 60, y: a.y + 30 }, { id: 11, ...b, type: 'pen' }]);
  expect(await px(page, DIRT, 8, 14)).toEqual(RED);
});

test('3D au doigt : tourner hors du bloc, peindre dessus', async ({ page }) => {
  await ready(page);
  await page.evaluate(() => nxts.setApp({ view: '3d' }));
  await page.waitForTimeout(500);
  const r = (await page.getByTestId('view3d').boundingBox())!, p0 = await page.evaluate(() => nxts.view3d.project([16, 8, 8])), h = await hash(page, DIRT);
  await fire(page, 'pointerdown', V3, [{ id: 11, x: r.x + 12, y: r.y + 60 }]);
  for (let i = 1; i <= 5; i++) await fire(page, 'pointermove', V3, [{ id: 11, x: r.x + 12 + i * 12, y: r.y + 60 }]);
  await fire(page, 'pointerup', V3, [{ id: 11, x: r.x + 72, y: r.y + 60 }]);
  expect(await hash(page, DIRT)).toBe(h);
  const p1 = await page.evaluate(() => nxts.view3d.project([16, 8, 8]));
  expect(Math.abs(p1.x - p0.x)).toBeGreaterThan(5);
  const c = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  await fire(page, 'pointerdown', V3, [{ id: 11, ...c }]);
  await fire(page, 'pointermove', V3, [{ id: 11, x: c.x + 20, y: c.y + 10 }]);
  await fire(page, 'pointerup', V3, [{ id: 11, x: c.x + 20, y: c.y + 10 }]);
  await expect.poll(() => hash(page, DIRT)).not.toBe(h);
});

test('gestes : pipette, annulation en série, menu à trois doigts, frotter, plein écran, ajustement', async ({ page }) => {
  await ready(page);
  const base = await hash(page, DIRT), c = await at2d(page, 8, 8), three = (dx: number, dy: number) => [0, 1, 2].map((i) => ({ id: 30 + i, x: c.x - 40 + i * 40 + dx, y: c.y + dy }));
  // Deux traits, puis deux doigts maintenus : tout est annulé en série, sans dessin parasite.
  await swipe(page, [2, 3], [12, 3]);
  await swipe(page, [2, 9], [12, 9]);
  const drawn = await hash(page, DIRT);
  await fire(page, 'pointerdown', V2, [{ id: 20, ...c }, { id: 21, x: c.x + 40, y: c.y }]);
  await expect.poll(() => hash(page, DIRT)).toBe(base);
  await fire(page, 'pointerup', V2, [{ id: 20, ...c }, { id: 21, x: c.x + 40, y: c.y }]);
  await page.evaluate(() => { nxts.engine.redo(); nxts.engine.redo(); });
  expect(await hash(page, DIRT)).toBe(drawn);
  // Doigt maintenu : prélève la couleur sans laisser de trace.
  await page.evaluate(() => nxts.setApp({ primary: '#00ff00' }));
  const r = await at2d(page, 6, 3);
  await fire(page, 'pointerdown', V2, [{ id: 11, ...r }]);
  await expect.poll(() => page.evaluate(() => nxts.app().primary)).toBe('#ff0000');
  await fire(page, 'pointerup', V2, [{ id: 11, ...r }]);
  expect(await hash(page, DIRT)).toBe(drawn);
  // Trois doigts vers le bas : copier et coller.
  await fire(page, 'pointerdown', V2, three(0, 0));
  for (let i = 1; i <= 6; i++) await fire(page, 'pointermove', V2, three(0, i * 14));
  await fire(page, 'pointerup', V2, three(0, 84));
  const menu = page.getByRole('menu', { name: 'Copier et coller' });
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Copier', exact: true }).click();
  await expect(menu).toHaveCount(0);
  expect(await page.evaluate(() => !!nxts.engine.clipboard)).toBe(true);
  // Trois doigts frottés : le calque est vidé, en une étape annulable.
  await fire(page, 'pointerdown', V2, three(0, 0));
  for (const dx of [20, 45, 70, 40, 10, -20, 10, 40, 70, 40, 10]) await fire(page, 'pointermove', V2, three(dx, 0));
  await fire(page, 'pointerup', V2, three(10, 0));
  expect(await hash(page, DIRT)).not.toBe(drawn);
  await page.evaluate(() => nxts.engine.undo());
  expect(await hash(page, DIRT)).toBe(drawn);
  // Pincement rapide : la vue est réajustée.
  await page.evaluate(() => nxts.view2d.fit());
  const fit = await page.evaluate(() => nxts.view2d.scale);
  await page.evaluate(([sel, x, y]) => {
    // D'un seul tenant : la durée du geste compte.
    const el = document.querySelector(sel as string)!, go = (kind: string, k: number) => [-1, 1].forEach((d, i) => el.dispatchEvent(new PointerEvent(kind, { pointerId: 20 + i, clientX: (x as number) + d * k, clientY: y as number, pointerType: 'touch', bubbles: true, cancelable: true })));
    go('pointerdown', 90); for (const k of [60, 30, 15]) go('pointermove', k); go('pointerup', 15);
  }, [V2, c.x, c.y] as const);
  await expect.poll(() => page.evaluate(() => nxts.view2d.scale)).toBeCloseTo(fit, 2);
  // Quatre doigts : plein écran, et le bouton pour en sortir.
  const four = [0, 1, 2, 3].map((i) => ({ id: 50 + i, x: c.x - 45 + i * 30, y: c.y }));
  await fire(page, 'pointerdown', V2, four);
  await fire(page, 'pointerup', V2, four);
  await expect(page.locator('.top')).toBeHidden();
  await page.getByRole('button', { name: 'Afficher l’interface' }).click();
  await expect(page.locator('.top')).toBeVisible();
});

test('stylet seul : le doigt ne dessine plus, le stylet oui', async ({ page }) => {
  await ready(page);
  await page.getByRole('button', { name: 'Actions', exact: true }).click();
  const p = page.getByRole('dialog', { name: 'Actions' });
  await p.getByRole('button', { name: 'Préf.' }).click();
  await p.getByText('Peindre avec le doigt').click();
  await p.getByRole('button', { name: 'Fermer' }).click();
  const h = await hash(page, DIRT);
  await swipe(page, [2, 6], [12, 6]);
  expect(await hash(page, DIRT)).toBe(h);
  await page.evaluate(() => nxts.view2d.fit());
  await swipe(page, [2, 6], [12, 6], 'pen', 1);
  expect(await px(page, DIRT, 7, 6)).toEqual(RED);
});
