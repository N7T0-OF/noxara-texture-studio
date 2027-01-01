// Génère les icônes de l'application à partir de public/icon.svg (à relancer si le logo change).
//   icone-*  : tuile aux coins arrondis, pour Windows, macOS et Linux
//   masque-* : plein cadre, le dessin reste dans la zone sûre que découpe Android
//   apple-180 : plein cadre, iOS arrondit lui-même
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';

const svg = readFileSync('public/icon.svg', 'utf8'), b = await chromium.launch(), p = await b.newPage();
mkdirSync('public/icones', { recursive: true });
const draw = async (name, s, { zoom, radius = 0 }) => {
  await p.setViewportSize({ width: s, height: s });
  const w = 20 / zoom, art = svg.replace(/viewBox="[^"]*"/, `viewBox="${8 - w / 2} ${8 - w / 2} ${w} ${w}"`).replace(/<path fill="#17181b" d="M-2-2h20v20H-2z"\/>/, '');
  await p.setContent(`<style>html,body{margin:0;background:transparent}div{width:${s}px;height:${s}px;border-radius:${s * radius}px;overflow:hidden;background:linear-gradient(160deg,#2b3240,#14161b)}svg{display:block;width:100%;height:100%}</style><div>${art}</div>`);
  await p.screenshot({ path: `public/icones/${name}-${s}.png`, omitBackground: true });
};
for (const s of [192, 512, 1024]) await draw('icone', s, { zoom: 1.12, radius: 0.22 });
for (const s of [192, 512]) await draw('masque', s, { zoom: 0.95 });
await draw('apple', 180, { zoom: 1.08 });
await b.close();
