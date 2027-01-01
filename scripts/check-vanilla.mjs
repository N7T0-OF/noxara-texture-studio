// Contrôle le moteur sur de vrais clients Minecraft (téléchargés chez Mojang, jamais versionnés).
//   npm run check:vanilla -- 1.20.1 1.21.1 [dossier de .jar]
import { createServer } from 'vite';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2), dir = args.find((a) => existsSync(a)) ?? '.vanilla-cache', ids = args.filter((a) => !existsSync(a));
mkdirSync(dir, { recursive: true });
const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const load = (m) => vite.ssrLoadModule(`/src/core/${m}.ts`);
const [{ indexArchive }, lib, model, { decodePNG, encodePNG }, { entityQuads }] = await Promise.all(['vanilla', 'library', 'model', 'png', 'entity'].map(load));
let manifest, bad = 0;
for (const id of ids.length ? ids : ['1.20.1', '1.21.1']) {
  const file = join(dir, `${id}.jar`);
  if (!existsSync(file)) {
    manifest ??= await (await fetch('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json')).json();
    const v = await (await fetch(manifest.versions.find((k) => k.id === id).url)).json();
    writeFileSync(file, Buffer.from(await (await fetch(v.downloads.client.url)).arrayBuffer()));
  }
  const t0 = performance.now(), { index, bin } = indexArchive(new Uint8Array(readFileSync(file)), id), t1 = performance.now();
  const cache = new Map(), get = (p) => { if (!cache.has(p)) cache.set(p, index.json[p] ? JSON.parse(index.json[p]) : null); return cache.get(p); };
  const list = lib.buildLibrary([...Object.keys(index.textures), ...Object.keys(index.json)], get, index.lang), t2 = performance.now();
  const issues = [], cats = {};
  for (const r of list) cats[r.category] = (cats[r.category] ?? 0) + 1;
  for (const [p, [o, l, w, h]] of Object.entries(index.textures)) try { const b = decodePNG(bin.subarray(o, o + l)); if (b.w !== w || b.h !== h) throw new Error('dimensions'); } catch (e) { issues.push(`${p}: ${e.message}`); }
  const t3 = performance.now();
  let empty = 0, quads = 0;
  for (const r of list.filter((k) => k.kind === 'block' && !lib.specialBlock(k.id))) {
    const bs = get(model.assetPath(r.id, 'blockstates'));
    const qs = model.stateModels(bs, model.defaultState(bs)).flatMap((a) => { const m = model.resolveModel(a.model, get); return m?.elements ? model.rotateState(model.elementQuads(m.elements, m.textures), a.x, a.y, a.z, a.uvlock) : []; });
    if (!qs.length) { empty++; continue; }
    quads += qs.length;
    for (const q of qs) { if (!index.textures[q.tex]) issues.push(`${r.id}: texture absente ${q.tex}`); if ([...q.o, ...q.eu, ...q.ev, ...q.uv, ...q.n].some((v) => !Number.isFinite(v))) issues.push(`${r.id}: géométrie invalide`); }
  }
  const ents = list.filter((r) => r.kind === 'texture' && entityQuads(r.id, index.textures[r.id][2], index.textures[r.id][3])).length;
  const s = index.textures['assets/minecraft/textures/block/dirt.png'], d = decodePNG(bin.subarray(s[0], s[0] + s[1]));
  if (Buffer.compare(Buffer.from(decodePNG(encodePNG(d)).data), Buffer.from(d.data))) issues.push('aller-retour PNG');
  console.log(`${id}: format ${index.format.major}.${index.format.minor}, ${Object.keys(index.textures).length} textures, ${list.length} ressources`, cats, `| ${quads} faces, ${empty} blocs sans modèle JSON, ${ents} entités 3D | index ${(t1 - t0) | 0} ms, bibliothèque ${(t2 - t1) | 0} ms, décodage de tous les PNG ${(t3 - t2) | 0} ms`);
  const uniq = [...new Set(issues)];
  uniq.slice(0, 15).forEach((i) => console.log('  ✗', i));
  bad += uniq.length;
}
await vite.close();
process.exit(bad ? 1 : 0);
