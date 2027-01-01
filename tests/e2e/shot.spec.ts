import { test } from '@playwright/test';
import { draw2d, newProject, openRes, setBrush } from './helpers';
declare const nxts: any; // eslint-disable-line @typescript-eslint/no-explicit-any
/* Capture du README, avec les textures inventées des tests : aucune ressource de Mojang. SHOT=1 npx playwright test shot --project=chromium */
test('capture du README', async ({ page }) => {
  test.skip(!process.env.SHOT);
  await newProject(page, 'Mon pack');
  await openRes(page, 'herbe', 'minecraft:grass_block');
  await openRes(page, 'sword', 'minecraft:diamond_sword');
  await openRes(page, 'terre', 'minecraft:dirt');
  await setBrush(page, { size: 2 }, '#35c1e4');
  await draw2d(page, [1, 4], [6, 6], [11, 3], [14, 5]);
  await page.getByRole('button', { name: 'Nouveau calque' }).click();
  await setBrush(page, { size: 2 }, '#ffb454');
  await draw2d(page, [2, 11], [7, 13], [13, 10]);
  await page.evaluate(() => { nxts.engine.setSel(null); nxts.setApp({ primary: '#fb5591', colorOpen: true, brushId: 'classic' }); });
  await page.waitForTimeout(700);
  await page.screenshot({ path: 'docs/capture.png' });
});
