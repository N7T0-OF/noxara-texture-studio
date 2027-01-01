// Essaie l'analyse de changement de version sur de vrais clients Minecraft déjà présents dans .vanilla-cache.
//   npm run check:vanilla -- 1.20.1 1.21.1 puis node scripts/check-migration.mjs 1.20.1 1.21.1
import { createServer } from 'vite';
import { readFileSync } from 'node:fs';

const [a = '1.20.1', b = '1.21.1'] = process.argv.slice(2), vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { indexArchive } = await vite.ssrLoadModule('/src/core/vanilla.ts'), { analyse } = await vite.ssrLoadModule('/src/core/migrate.ts');
const read = (v) => indexArchive(new Uint8Array(readFileSync(`.vanilla-cache/${v}.jar`)), v).index, from = read(a), to = read(b), t = performance.now();
// Le pire cas : un pack qui remplace tout le jeu.
const r = analyse([...Object.keys(from.textures), ...Object.keys(from.json)].map((path) => ({ path, json: path.endsWith('.json') ? from.json[path] : null })), from, to);
const n = (l) => r.issues.filter((i) => i.level === l).length;
console.log(`${a} → ${b} : ${r.ok} compatibles, ${r.moves.length} déplacés, ${n('error')} erreurs, ${n('warn')} avertissements, ${n('info')} infos en ${Math.round(performance.now() - t)} ms`);
r.moves.slice(0, 15).forEach((m) => console.log(`  ${m.from} → ${m.to} (${m.why})`));
r.issues.filter((i) => i.level !== 'info').slice(0, 12).forEach((i) => console.log(`  ${i.level} ${i.path} : ${i.text}`));
const same = analyse(Object.keys(to.textures).map((path) => ({ path })), to, to);
if (same.issues.length || same.moves.length) { console.error('Une version comparée à elle-même ne doit rien signaler.'); process.exitCode = 1; }
await vite.close();
