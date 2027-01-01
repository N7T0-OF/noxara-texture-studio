import { defineConfig, devices } from '@playwright/test';

const desktop = { viewport: { width: 1366, height: 900 } };
const touch = /touch\.spec\.ts/;

// Sans écran ni carte graphique, Firefox ne crée pas de WebGL : sur GitHub, il tourne fenêtré sous xvfb.
// EDGE=1 ajoute Microsoft Edge (le navigateur installé sur la machine, pas un build Playwright).
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 4,
  timeout: 45_000,
  expect: { timeout: 8_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'line',
  // Le service worker intercepterait les requêtes simulées ; il a son propre test.
  use: { baseURL: 'http://localhost:4173/', actionTimeout: 12_000, serviceWorkers: 'block', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  webServer: { command: 'npm run preview', url: 'http://localhost:4173/', reuseExistingServer: !process.env.CI },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], ...desktop } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], ...desktop, headless: !process.env.CI, launchOptions: { firefoxUserPrefs: { 'webgl.force-enabled': true, 'webgl.disabled': false } } } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], ...desktop } },
    { name: 'ipad', testMatch: touch, use: { ...devices['iPad Pro 11 landscape'] } },
    { name: 'ipad-portrait', testMatch: touch, use: { ...devices['iPad Pro 11'] } },
    { name: 'phone', testMatch: touch, use: { ...devices['Pixel 7'] } },
    ...(process.env.EDGE ? [{ name: 'edge', use: { ...devices['Desktop Edge'], ...desktop, channel: 'msedge' } }] : []),
  ],
});
