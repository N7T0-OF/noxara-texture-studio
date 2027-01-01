/*
 * Installe réellement l'application dans un navigateur, comme une personne le ferait, puis vérifie tout le parcours.
 *   node scripts/check-install.mjs chrome|msedge [adresse du site]
 * Sans adresse, sert dist/. Prévu pour une machine jetable : il crée des raccourcis système, puis désinstalle.
 * Sous Windows, le bouton natif du navigateur est cliqué par l'API d'accessibilité ; ailleurs, l'installation passe par DevTools.
 */
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';

const [channel = 'chrome', pub] = process.argv.slice(2), ROOT = 'noxara-texture-studio', OUT = 'test-results/installation', win = process.platform === 'win32';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
mkdirSync(OUT, { recursive: true });
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), log = (...a) => { console.log(`[${channel}]`, ...a); appendFileSync(`${OUT}/${channel}.txt`, `${a.join(' ')}\n`); };
let bad = 0;
const check = (name, ok, more = '') => { if (!ok) bad++; log(ok ? 'OK   ' : 'ÉCHEC', name, more); };

let srv, url = pub;
if (!url) {
  srv = createServer((q, r) => {
    const f = new URL(q.url, 'http://x').pathname.replace(`/${ROOT}/`, '').replace(/^\//, '') || 'index.html', p = join('dist', f);
    if (!existsSync(p) || !statSync(p).isFile()) return void r.writeHead(404).end();
    let b = readFileSync(p);
    if (f === 'manifest.webmanifest') b = b.toString().replace('https://n7t0-of.github.io/', `http://localhost:${srv.address().port}/`);
    r.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'text/plain' }).end(b);
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  url = `http://localhost:${srv.address().port}/${ROOT}/`;
}
const profile = mkdtempSync(join(tmpdir(), 'noxara-profil-')), mark = profile.split(/[\\/]/).pop();
const ps = (s) => execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,System.Windows.Forms,System.Drawing; $A=[Windows.Automation.AutomationElement]; function Get-Ours { foreach($w in $A::RootElement.FindAll('Children',[Windows.Automation.Condition]::TrueCondition)){ if($w.Current.ClassName -like 'Chrome_WidgetWin*' -and (Get-CimInstance Win32_Process -Filter "ProcessId=$($w.Current.ProcessId)").CommandLine -like '*${mark}*'){ $w } } }; ${s}`], { encoding: 'utf8', timeout: 40_000 }).trim();
/** Clique un bouton des fenêtres natives de ce navigateur, jamais d'un autre programme. */
const native = (re) => { try { return click(re); } catch (e) { return `sans réponse (${e.code ?? e.status}) ${String(e.stderr ?? '').trim().split('\n')[0]}`; } }; // la fenêtre peut se fermer pendant le clic
const click = (re) => ps(`$c=New-Object Windows.Automation.PropertyCondition($A::ControlTypeProperty,[Windows.Automation.ControlType]::Button); $seen=@(); foreach($w in Get-Ours){ foreach($e in $w.FindAll('Descendants',$c)){ if($e.Current.FrameworkId -ne 'Chrome' -or $e.Current.ClassName -match 'Md|Button'){ $seen+=$e.Current.Name; if($e.Current.Name -match '${re}' -and $e.Current.ClassName -match 'MdTextButton'){ $n=$e.Current.Name; "CLIC $n"; try { $e.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke() } catch { }; exit 0 } } } }; 'vus: ' + (($seen | Select-Object -Unique) -join ' | ')`);
const shot = (n) => { if (win) try { ps(`$b=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object Drawing.Bitmap $b.Width,$b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size); $i.Save("$pwd\\${OUT.replaceAll('/', '\\')}\\${channel}-${n}.png")`); } catch (e) { log('capture impossible', e.message.split('\n')[0]); } };
const state = (p) => p.evaluate(async () => ({ standalone: matchMedia('(display-mode: standalone)').matches, related: (await navigator.getInstalledRelatedApps?.())?.length ?? null, buttons: [...document.querySelectorAll('.home-acts button')].map((b) => b.textContent.trim()), toasts: [...document.querySelectorAll('.toast')].map((t) => t.textContent) }));
const INSTALL = 'Installer Noxara Texture Studio', DONE = 'Application installée', OPEN = 'Ouvrir Noxara';

const ctx = await chromium.launchPersistentContext(profile, { channel, headless: false, viewport: null, args: ['--enable-devtools-pwa-handler', '--bypass-app-banner-engagement-checks', '--window-size=1280,860', '--no-first-run'] });
const page = ctx.pages()[0];
log('version', await page.evaluate(() => navigator.userAgent.match(/Edg\/[\d.]+|Chrome\/[\d.]+/g).pop()));
try {
  await page.goto(url);
  const cdp = await ctx.newCDPSession(page), { manifest: _m, errors } = await cdp.send('Page.getAppManifest');
  check('manifeste lu sans erreur', !errors.length, JSON.stringify(errors));
  const inst = (await cdp.send('Page.getInstallabilityErrors')).installabilityErrors.filter((e) => e.errorId !== 'in-incognito');
  check('installable', !inst.length, JSON.stringify(inst));
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.evaluate(() => { window.evts = []; for (const n of ['appinstalled']) addEventListener(n, () => window.evts.push(n)); });
  await page.getByTestId('install').click();
  await page.getByTestId('install-go').waitFor({ timeout: 10_000 }).then(() => check('beforeinstallprompt reçu, bouton Installer', true), () => check('beforeinstallprompt reçu, bouton Installer', false));
  if (win) {
    await page.getByTestId('install-go').click();
    await wait(2500); shot('1-demande');
    let r = '';
    // Chrome montre d'abord l'aperçu (Suivant), puis la confirmation (Installer).
    for (let i = 0; i < 6 && !/^CLIC Install/.test(r); i++) { r = native('^(Install|Installer|Next|Suivant)$'); log('demande du navigateur', r); await wait(1500); }
    check('fenêtre d’installation du navigateur', /^CLIC Install/.test(r), r);
  } else { log('installation par DevTools', JSON.stringify(await cdp.send('PWA.install', { manifestId: url, installUrlOrBundleUrl: url }).catch((e) => e.message.split('\n')[0]))); }
  await wait(5000); shot('2-installee');
  // Chrome confirme, puis propose de déplacer l'onglet dans la fenêtre de l'application.
  if (win && !(await state(page)).standalone) { log('après confirmation', native('^(Open tab in app|Ouvrir l.onglet dans l.application|Open.*app.*)$')); await wait(3000); shot('2b-fenetre'); }
  const all = await Promise.all(ctx.pages().filter((p) => p.url().startsWith(url)).map(state));
  log('fenêtres', JSON.stringify(all));
  if (win) {
    check('confirmation du navigateur (appinstalled)', (await page.evaluate(() => window.evts).catch(() => [])).includes('appinstalled'));
    check('fenêtre autonome', all.some((s) => s.standalone));
    check('pas de bouton Installer dans l’application', all.filter((s) => s.standalone).every((s) => !s.buttons.includes(INSTALL) && !s.buttons.includes(DONE)));
    let links = '';
    for (let i = 0; i < 5 && !links; i++) { links = ps(`Get-ChildItem "$env:APPDATA\\Microsoft\\Windows\\Start Menu","$env:USERPROFILE\\Desktop" -Recurse -Filter *Noxara* -ErrorAction SilentlyContinue | % FullName; Get-StartApps | ? Name -like *Noxara* | % { 'menu Démarrer : ' + $_.Name }; Get-ItemProperty HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\* -ErrorAction SilentlyContinue | ? DisplayName -like *Noxara* | % { 'applications installées : ' + $_.DisplayName }; exit 0`); if (!links) await wait(2000); }
    check('raccourci système', /Noxara/.test(links), links.replaceAll('\r\n', ' ; '));
  }
  const tab = await ctx.newPage();
  await tab.goto(url); await wait(2000);
  const t = await state(tab);
  check('dans un onglet : Application installée et Ouvrir Noxara', t.buttons.includes(DONE) && t.buttons.includes(OPEN) && !t.buttons.includes(INSTALL), JSON.stringify(t));
  if (win && t.buttons.includes(OPEN)) {
    await tab.getByTestId('launch').click();
    await wait(1500); shot('3-ouvrir');
    for (let i = 0; i < 3; i++) { const r = native('^(Open|Ouvrir|Allow|Autoriser|Open Noxara.*|Ouvrir Noxara.*)$'); log('demande du navigateur', r); if (!r.startsWith('CLIC')) break; await wait(1500); }
    await wait(2500); shot('4-ouverte');
    const f = await Promise.all(ctx.pages().map(async (p) => [p.url(), ...(await p.evaluate(() => [matchMedia('(display-mode: standalone)').matches, document.hasFocus()]))]));
    check('Ouvrir Noxara met l’application devant', f.some(([, app, focus]) => app && focus), JSON.stringify(f));
  }
  log('désinstallation', JSON.stringify(await (await ctx.newCDPSession(tab)).send('PWA.uninstall', { manifestId: url }).catch((e) => e.message.split('\n')[0])));
  await wait(2500);
} catch (e) { bad++; log('ÉCHEC', e.message.split('\n').slice(0, 5).join(' ')); shot('echec'); } finally { await ctx.close().catch(() => undefined); srv?.closeAllConnections(); srv?.close(); }
process.exit(bad ? 1 : 0);
