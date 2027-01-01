// Génère les icônes PNG de la PWA à partir de public/icon.svg (à relancer si le logo change).
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';

const svg = readFileSync('public/icon.svg', 'utf8'), b = await chromium.launch(), p = await b.newPage();
for (const s of [180, 512]) {
  await p.setViewportSize({ width: s, height: s });
  await p.setContent(`<style>body{margin:0;background:#17181b}svg{display:block;width:${s}px;height:${s}px}</style>${svg}`);
  await p.screenshot({ path: `public/icon-${s}.png` });
}
await b.close();
