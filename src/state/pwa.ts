import { create } from 'zustand';
import { detect } from '../core/platform';
import { db } from './db';
import { engine } from './engine';
import { app, openDialog, setApp, toast } from './store';

/*
 * Installation en application et mises à jour.
 * Rien n'est annoncé sans signal du navigateur : « installée » vient de l'événement appinstalled,
 * de getInstalledRelatedApps, ou du fait que la page tourne déjà dans sa propre fenêtre.
 */
interface PromptEvent extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
interface LaunchQueue { setConsumer(f: (p: { targetURL?: string }) => void): void }
type Nav = Navigator & { standalone?: boolean; getInstalledRelatedApps?: () => Promise<unknown[]> };
/** app : ouverte comme application ; installed : ailleurs sur l'appareil ; prompt : le navigateur peut installer ; manual : à faire à la main. */
type Mode = 'app' | 'installed' | 'prompt' | 'manual';
interface Pwa { mode: Mode; installing: boolean; /** ready : nouvelle version prête ; reload : une autre fenêtre l'a déjà activée */ update: 'ready' | 'reload' | null; later: boolean; next: string; updating: boolean; offline: boolean; /** fichiers en mémoire, l'application peut s'ouvrir sans réseau */ cached: boolean }

const nav = navigator as Nav, KNOWN = 'nxts-installed', RESUME = 'nxts-resume';
export const platform = detect(nav.userAgent, nav.maxTouchPoints);
/** Le lien web+noxara: ouvre l'application installée, dans Chrome et Edge sur ordinateur seulement. */
export const canLaunch = ['windows', 'mac', 'linux'].includes(platform.os) && ['chrome', 'edge'].includes(platform.browser);
const own = () => nav.standalone === true || ['standalone', 'minimal-ui', 'window-controls-overlay'].some((m) => matchMedia(`(display-mode: ${m})`).matches);

export const usePwa = create<Pwa>()(() => ({ mode: own() ? 'app' : localStorage.getItem(KNOWN) ? 'installed' : 'manual', installing: false, update: null, later: false, next: '', updating: false, offline: !nav.onLine, cached: false }));
const set = (p: Partial<Pwa>) => usePwa.setState(p), get = () => usePwa.getState();

// --- Installation ---
let offer: PromptEvent | null = null, slow = 0;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  offer = e as PromptEvent;
  localStorage.removeItem(KNOWN); // proposé seulement si l'application n'est pas installée
  if (get().mode !== 'app') set({ mode: 'prompt' });
});
addEventListener('appinstalled', () => {
  clearTimeout(slow);
  offer = null;
  localStorage.setItem(KNOWN, '1');
  set({ mode: own() ? 'app' : 'installed', installing: false });
  if (app().dialog === 'pwa') setApp({ dialog: null, dialogData: null });
  void nav.storage?.persist?.().catch(() => undefined);
  toast('Noxara Texture Studio est installé sur cet appareil.', 'ok');
});
/** Ouvre la fenêtre d'installation du navigateur. Un refus ne change rien. */
export async function install() {
  const e = offer;
  if (!e) return set({ mode: 'manual' });
  offer = null; // un événement ne sert qu'une fois ; le navigateur en renvoie un après un refus
  set({ installing: true });
  try {
    await e.prompt();
    if ((await e.userChoice).outcome === 'dismissed') { set({ installing: false, mode: offer ? 'prompt' : 'manual' }); toast('Installation annulée. L’atelier reste utilisable ici.'); return; }
    // Accepté : appinstalled confirmera. Sur Android, la préparation peut prendre un moment.
    slow = window.setTimeout(() => { if (get().installing) { set({ installing: false, mode: offer ? 'prompt' : 'manual' }); toast('Le navigateur n’a pas confirmé l’installation.', 'error'); } }, 90_000);
  } catch (x) { set({ installing: false, mode: offer ? 'prompt' : 'manual' }); toast(`Installation impossible : ${(x as Error).message}`, 'error'); }
}
/** Ouvre l'application installée. Sans réaction du système, explique où la trouver. */
export function launch() {
  let left = false;
  const gone = () => { left = true; };
  addEventListener('blur', gone, { once: true });
  const a = document.createElement('a');
  a.href = 'web+noxara:galerie';
  a.click();
  setTimeout(() => { removeEventListener('blur', gone); if (!left && document.hasFocus()) openDialog('pwa'); }, 2500);
}
for (const m of ['standalone', 'minimal-ui', 'window-controls-overlay', 'browser']) matchMedia(`(display-mode: ${m})`).addEventListener('change', () => {
  if (own()) set({ mode: 'app' });
  else if (matchMedia('(display-mode: browser)').matches && get().mode === 'app') set({ mode: offer ? 'prompt' : 'installed' }); // le plein écran, lui, ne compte pas
});
addEventListener('online', () => set({ offline: false }));
addEventListener('offline', () => set({ offline: true }));

// --- Raccourcis de l'icône ---
let home: () => Promise<void> = async () => undefined;
async function shortcut(search: string) {
  const a = new URLSearchParams(search).get('action');
  if (a === 'nouveau') { if (engine.rec) await home(); openDialog('new'); }
  if (a === 'reprendre' && !engine.rec) { const [p] = await db.projects(); if (p) await engine.open(p.id); else toast('Aucun projet à reprendre pour l’instant.'); }
}
export async function startPwa(goHome: () => Promise<void>) {
  home = goHome;
  let first: string | null = location.search;
  if (first) history.replaceState(history.state, '', location.pathname);
  // Application déjà ouverte : le système lui transmet l'adresse au lieu de la recharger.
  (window as unknown as { launchQueue?: LaunchQueue }).launchQueue?.setConsumer((p) => {
    const s = p.targetURL ? new URL(p.targetURL).search : '';
    if (s === first) { first = null; return; }
    first = null;
    void shortcut(s).catch((e) => toast((e as Error).message, 'error'));
  });
  void nav.getInstalledRelatedApps?.().then((l) => { if (l.length && get().mode !== 'app') { localStorage.setItem(KNOWN, '1'); set({ mode: 'installed' }); } }, () => undefined);
  const back = sessionStorage.getItem(RESUME);
  sessionStorage.removeItem(RESUME);
  try {
    if (back !== null) { if (back) await engine.open(back); toast(`Noxara est à jour : version ${__APP_VERSION__}.`, 'ok'); }
    else if (first) await shortcut(first);
  } catch (e) { toast((e as Error).message, 'error'); }
}

// --- Mises à jour ---
let reg: ServiceWorkerRegistration | undefined, mine = false;
const ask = (w: ServiceWorker) => new Promise<{ version: string; files: string[] } | null>((ok) => { const c = new MessageChannel(); c.port1.onmessage = (e) => ok(e.data); w.postMessage('version', [c.port2]); setTimeout(() => ok(null), 2000); });
/** Les scripts de cette page font-ils partie de cette version ? */
const same = (files: string[]) => [...document.querySelectorAll<HTMLScriptElement>('script[src]')].every((s) => files.includes(s.src));
async function waiting(w: ServiceWorker) {
  const v = await ask(w);
  if (v && same(v.files)) w.postMessage('activer'); // la page est déjà la nouvelle : rien à recharger
  else set({ update: 'ready', later: false, next: v?.version ?? '' });
}
async function reload() {
  engine.commitFloat();
  await engine.flush();
  sessionStorage.setItem(RESUME, engine.rec?.id ?? '');
  location.reload();
}
/** Enregistre le travail, active la nouvelle version et recharge. IndexedDB et les réglages ne sont pas touchés. */
export async function applyUpdate() {
  set({ updating: true });
  try {
    engine.commitFloat();
    await engine.flush();
    if (get().update === 'ready' && reg?.waiting) { mine = true; reg.waiting.postMessage('activer'); setTimeout(() => void reload(), 8000); } else await reload();
  } catch (e) { set({ updating: false }); toast(`Mise à jour reportée, l’enregistrement a échoué : ${(e as Error).message}`, 'error'); }
}
/** Renvoie vrai si une nouvelle version est trouvée. */
export async function checkUpdate(): Promise<boolean> {
  if (!reg) return false;
  await reg.update();
  return !!(reg.installing ?? reg.waiting);
}
export async function startUpdates() {
  const sw = nav.serviceWorker;
  if (!sw) return;
  sw.addEventListener('controllerchange', () => void (async () => {
    set({ cached: true });
    if (mine) return reload();
    const v = sw.controller && (await ask(sw.controller));
    if (!v || same(v.files)) return;
    // Une autre fenêtre a fait la mise à jour : celle-ci suit, sans interrompre un dessin en cours.
    if (document.hidden) await reload(); else set({ update: 'reload', later: false, next: v.version });
  })().catch((e) => toast((e as Error).message, 'error')));
  try { reg = await sw.register('./sw.js', { updateViaCache: 'none' }); } catch { return; }
  if (!reg) return; // service workers bloqués par le navigateur : l'atelier marche, sans copie hors connexion
  set({ cached: !!reg.active });
  const watch = (w: ServiceWorker | null) => w?.addEventListener('statechange', () => { if (w.state === 'installed' && reg!.active) void waiting(w); });
  if (reg.waiting && reg.active) void waiting(reg.waiting);
  watch(reg.installing);
  reg.addEventListener('updatefound', () => watch(reg!.installing));
  let last = Date.now();
  const look = () => { if (!document.hidden && nav.onLine && Date.now() - last > 15 * 60_000) { last = Date.now(); void reg!.update().catch(() => undefined); } };
  document.addEventListener('visibilitychange', look);
  setInterval(look, 5 * 60_000);
}
