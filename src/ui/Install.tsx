import { useEffect, useState, type ReactNode } from 'react';
import { AppWindow, CircleCheck, CloudOff, Download, ExternalLink, MonitorDown, RefreshCw } from 'lucide-react';
import { guideFor, splitStorage, type Guide } from '../core/platform';
import { db, type ProjectRec } from '../state/db';
import { exportProject } from '../state/io';
import { applyUpdate, canLaunch, checkUpdate, install, launch, platform, usePwa } from '../state/pwa';
import { closeDialog, openDialog, toast } from '../state/store';
import { Dialog } from './bits';

const NAME = 'Installer Noxara Texture Studio';
/** Galerie : Installer, ou Ouvrir si l'application est déjà là. Rien dans l'application elle-même. */
export function InstallButtons() {
  const { mode } = usePwa();
  if (mode === 'app') return null;
  if (mode !== 'installed') return <button type="button" className="btn inst" data-testid="install" onClick={() => openDialog('pwa')}><MonitorDown /> {NAME}</button>;
  return <>{canLaunch && <button type="button" className="btn inst" data-testid="launch" onClick={launch}><ExternalLink /> Ouvrir Noxara</button>}<button type="button" className="btn quiet" data-testid="installed" onClick={() => openDialog('pwa')}><CircleCheck /> Application installée</button></>;
}
export function InstallAct({ go }: { go: (f: () => unknown) => () => void }) {
  const { mode } = usePwa();
  if (mode === 'app') return null;
  return <button type="button" className={`act ${mode === 'installed' ? '' : 'sky'}`} onClick={go(() => openDialog('pwa'))}>{mode === 'installed' ? <><CircleCheck /> Application installée</> : <><MonitorDown /> {NAME}</>}</button>;
}
export const OfflineBadge = () => usePwa((s) => s.offline) ? <span className="offline" role="status"><CloudOff /> Hors connexion</span> : null;

/* Croquis : la barre du navigateur, avec l'endroit à toucher en couleur. */
const SHARE = 'M-4-1h-3v11H7V-1H4M0 5V-9M-4-5l4-4 4 4', PLUS = 'M-8-8H8V8H-8zM0-4V4M-4 0H4';
const Mark = ({ x, y, d, on }: { x: number; y: number; d: string; on?: boolean }) => <g transform={`translate(${x} ${y})`}>{on && <circle r="15" className="hit" />}<path d={d} className={on ? 'ico on' : 'ico'} /></g>;
const Dots = ({ x, y, on, up }: { x: number; y: number; on?: boolean; up?: boolean }) => <g transform={`translate(${x} ${y})`}>{on && <circle r="15" className="hit" />}{[-5, 0, 5].map((k) => <circle key={k} cx={up ? 0 : k} cy={up ? k : 0} r="1.8" className={on ? 'dot on' : 'dot'} />)}</g>;
const Bar = ({ x, y, w }: { x: number; y: number; w: number }) => <><rect x={x} y={y - 10} width={w} height="20" rx="10" className="soft" /><text x={x + w / 2} y={y + 4} className="url">{w < 110 ? 'n7t0-of…' : 'n7t0-of.github.io'}</text></>;
const Menu = ({ label, icon }: { label: string; icon?: string }) => <><rect x="18" y="10" width="164" height="100" rx="12" className="soft" />{[30, 90].map((y) => <rect key={y} x="32" y={y - 4} width={y === 30 ? 84 : 66} height="8" rx="4" className="line" />)}<rect x="24" y="44" width="152" height="32" rx="9" className="hit" /><text x="33" y="64" className="lab">{label}</text>{icon && <g transform="translate(163 60) scale(.72)"><path d={icon} className="ico on" /></g>}</>;
const Sketch = ({ children, label }: { children: ReactNode; label: string }) => <svg viewBox="0 0 200 120" className="sketch" role="img" aria-label={label}><rect x=".5" y=".5" width="199" height="119" rx="14" className="frame" />{children}</svg>;
const Confirm = ({ ok }: { ok: string }) => <><rect x="18" y="14" width="164" height="92" rx="12" className="soft" /><image href="./icones/icone-192.png" x="32" y="46" width="38" height="38" /><text x="80" y="69" className="lab">Noxara Studio</text><rect x="118" y="20" width="58" height="22" rx="11" className="hit" /><text x="147" y="35" className="lab mid">{ok}</text></>;
type Step = [text: ReactNode, art?: ReactNode];
const GUIDES: Record<Exclude<Guide, 'none'>, { where: string; steps: Step[]; note?: string }> = {
  iphone: { where: 'Sur iPhone', note: 'Selon la version d’iOS, le bouton Partager est déjà visible en bas de l’écran : le menu ••• n’est alors pas nécessaire. Si « Sur l’écran d’accueil » n’apparaît pas, ouvrir cette page dans Safari.', steps: [
    [<>Toucher <b>•••</b> près de l’adresse, puis <b>Partager</b>.</>, <><Bar x={42} y={98} w={100} /><Dots x={166} y={98} on /><Mark x={166} y={56} d={SHARE} on /></>],
    [<>Faire défiler et choisir <b>Sur l’écran d’accueil</b>.</>, <Menu label="Sur l’écran d’accueil" icon={PLUS} />],
    [<>Laisser <b>Ouvrir comme app web</b> activé si l’option est là, puis toucher <b>Ajouter</b>.</>, <Confirm ok="Ajouter" />]] },
  ipad: { where: 'Sur iPad', note: 'Si le bouton Partager n’est pas visible, il est dans le menu ••• de la barre d’adresse. Si « Sur l’écran d’accueil » n’apparaît pas, ouvrir cette page dans Safari.', steps: [
    [<>Toucher <b>Partager</b>, en haut à droite de Safari.</>, <><Bar x={34} y={26} w={112} /><Mark x={170} y={26} d={SHARE} on /></>],
    [<>Choisir <b>Sur l’écran d’accueil</b>.</>, <Menu label="Sur l’écran d’accueil" icon={PLUS} />],
    [<>Laisser <b>Ouvrir comme app web</b> activé si l’option est là, puis toucher <b>Ajouter</b>.</>, <Confirm ok="Ajouter" />]] },
  android: { where: 'Sur Android', steps: [
    [<>Toucher le menu <b>⋮</b> du navigateur.</>, <><Bar x={14} y={26} w={140} /><Dots x={176} y={26} on up /></>],
    [<>Choisir <b>Ajouter à l’écran d’accueil</b> ou <b>Installer l’application</b>.</>, <Menu label="Installer l’application" />],
    [<>Confirmer avec <b>Installer</b>.</>, <Confirm ok="Installer" />]] },
  'android-firefox': { where: 'Dans Firefox sur Android', steps: [
    [<>Toucher le menu <b>⋮</b>.</>, <><Bar x={14} y={98} w={140} /><Dots x={176} y={98} on up /></>],
    [<>Choisir <b>Ajouter à l’écran d’accueil</b> ou <b>Installer</b>.</>, <Menu label="Installer" />],
    [<>Confirmer.</>, <Confirm ok="Ajouter" />]] },
  samsung: { where: 'Dans Samsung Internet', steps: [
    [<>Toucher le menu <b>☰</b>, en bas à droite.</>, <><Bar x={14} y={26} w={172} /><Mark x={176} y={98} d="M-7-5H7M-7 0H7M-7 5H7" on /></>],
    [<>Choisir <b>Ajouter la page à</b>, puis <b>Écran d’accueil</b>.</>, <Menu label="Écran d’accueil" />],
    [<>Confirmer.</>, <Confirm ok="Ajouter" />]] },
  chrome: { where: 'Dans Chrome', note: 'Si l’application est déjà installée, Chrome propose ici de l’ouvrir.', steps: [
    [<>Ouvrir le menu <b>⋮</b>, en haut à droite.</>, <><Bar x={14} y={26} w={140} /><Dots x={176} y={26} on up /></>],
    [<>Choisir <b>Caster, enregistrer et partager</b>, puis <b>Installer la page en tant qu’application</b>.</>, <Menu label="Installer la page…" />],
    [<>Confirmer avec <b>Installer</b>.</>, <Confirm ok="Installer" />]] },
  edge: { where: 'Dans Edge', note: 'Si l’application est déjà installée, Edge propose ici de l’ouvrir.', steps: [
    [<>Ouvrir le menu <b>…</b>, en haut à droite.</>, <><Bar x={14} y={26} w={140} /><Dots x={176} y={26} on /></>],
    [<>Choisir <b>Autres outils</b>, <b>Applications</b>, puis <b>Installer ce site en tant qu’application</b>.</>, <Menu label="Installer ce site…" />],
    [<>Confirmer avec <b>Installer</b>.</>, <Confirm ok="Installer" />]] },
  'firefox-windows': { where: 'Dans Firefox sur Windows', note: 'Il faut Firefox 143 ou plus récent. Le bouton n’existe pas en navigation privée.', steps: [
    [<>Cliquer sur l’icône <b>applications web</b>, à droite de la barre d’adresse.</>, <><Bar x={14} y={26} w={136} /><Mark x={174} y={26} d="M-8-7H8V7H-8zM-8-3H8M0 0V5M-2 3l2 2 2-2" on /></>],
    [<>Confirmer : Noxara s’ouvre dans sa fenêtre et s’ajoute à la barre des tâches et au menu Démarrer.</>, <Confirm ok="Ajouter" />]] },
  'safari-mac': { where: 'Dans Safari sur Mac', note: 'Il faut macOS Sonoma ou plus récent.', steps: [
    [<>Ouvrir le menu <b>Fichier</b>, ou <b>Partager</b> dans la barre d’outils.</>, <><Bar x={34} y={26} w={112} /><Mark x={170} y={26} d={SHARE} on /></>],
    [<>Choisir <b>Ajouter au Dock</b>.</>, <Menu label="Ajouter au Dock" icon={PLUS} />],
    [<>Confirmer avec <b>Ajouter</b>.</>, <Confirm ok="Ajouter" />]] },
};
function Steps({ g }: { g: Guide }) {
  if (g === 'none') return <p className="issue">Ce navigateur ne sait pas installer un site en application. Ouvrir cette page dans Chrome, Edge ou, sur un appareil Apple, Safari. L’atelier marche aussi ici, dans un onglet.</p>;
  const { where, steps, note } = GUIDES[g];
  return <section><h3>{where}</h3><ol className="howto">{steps.map(([t, art], i) => <li key={i}>{art && <Sketch label={`Étape ${i + 1}`}>{art}</Sketch>}<span><b className="step-n">{i + 1}</b><span>{t}</span></span></li>)}</ol>{note && <p className="note">{note}</p>}</section>;
}
/** Sur Apple, l'application repart d'un stockage vide : proposer d'emporter les projets avant. */
function Carry() {
  const [list, setList] = useState<ProjectRec[]>([]);
  useEffect(() => void db.projects().then(setList, () => undefined), []);
  return <section className="issue warn"><p><b>L’application installée ne voit pas les projets de ce navigateur.</b> Apple sépare les deux stockages. {list.length ? 'Exporter les projets ci-dessous, puis les ouvrir dans l’application avec « Ouvrir un .nxts ».' : 'Mieux vaut l’installer avant de commencer un projet.'}</p>{list.length > 0 && <ul className="conf">{list.map((p) => <li key={p.id}><span>{p.name}</span><button type="button" className="link" onClick={() => exportProject(p.id).catch((e) => toast((e as Error).message, 'error'))}>Exporter en .nxts</button></li>)}</ul>}</section>;
}
export function InstallDialog() {
  const { mode, installing } = usePwa(), [manual, setManual] = useState(false), g = guideFor(platform), home = ['iphone', 'ipad', 'android'].includes(platform.os) ? 'sur l’écran d’accueil' : platform.os === 'mac' ? 'dans le Dock ou les applications' : platform.os === 'windows' ? 'dans le menu Démarrer, et sur le bureau si vous l’avez choisi' : 'dans le menu des applications';
  if (mode === 'app' || (mode === 'installed' && !manual)) return <Dialog title="Application installée" footer={mode === 'installed' && canLaunch ? <button type="button" className="btn pri" onClick={() => { closeDialog(); launch(); }}><ExternalLink /> Ouvrir Noxara</button> : undefined}>
    <div className="inst-top"><img src="./icones/icone-192.png" alt="" /><p>Noxara Texture Studio est sur cet appareil. Son icône se trouve {home}.</p></div>
    {mode === 'installed' && <p className="note">Désinstallée depuis ? <button type="button" className="link" onClick={() => setManual(true)}>Voir comment la réinstaller</button></p>}</Dialog>;
  const auto = mode === 'prompt' || installing;
  return <Dialog title={NAME} wide={!auto} footer={auto ? <><button type="button" className="btn" onClick={closeDialog}>Plus tard</button><button type="button" className="btn pri" data-testid="install-go" disabled={installing} onClick={() => void install()}><Download /> {installing ? 'Installation…' : 'Installer'}</button></> : undefined}>
    <div className="inst-top"><img src="./icones/icone-192.png" alt="" /><div><p>Accède à ton atelier de création Minecraft directement depuis ton appareil.</p>
      <ul><li>Ouverture rapide, dans une fenêtre indépendante</li><li>Icône {home}</li><li>Projets gardés sur l’appareil</li><li>Dessin et export sans connexion</li></ul></div></div>
    {!auto && <Steps g={g} />}
    {splitStorage(platform) && <Carry />}
    <p className="note">C’est le même atelier que sur le site, avec les mêmes limites du navigateur. Une connexion reste nécessaire pour télécharger une version de Minecraft.</p>
  </Dialog>;
}
/** Paramètres : état de l'application, hors connexion et mises à jour. */
export function AppSection() {
  const { mode, cached, update, offline } = usePwa(), [busy, setBusy] = useState(false);
  const look = async () => { setBusy(true); try { if (!(await checkUpdate())) toast(`La version ${__APP_VERSION__} est la plus récente.`, 'ok'); } catch { toast('Vérification impossible sans connexion.', 'error'); } finally { setBusy(false); } };
  return <section><h3>Application</h3><p className="note">Version {__APP_VERSION__}. {mode === 'app' ? 'Ouverte comme application. ' : ''}{cached ? 'Prête à s’ouvrir sans connexion ; les versions de Minecraft déjà chargées restent disponibles.' : 'La copie hors connexion n’est pas encore prête.'}</p>
    <div className="row wrap"><InstallButtons />{update ? <button type="button" className="btn pri" onClick={() => void applyUpdate()}><RefreshCw /> Mettre à jour maintenant</button> : <button type="button" className="btn" disabled={busy || !cached || offline} onClick={() => void look()}><RefreshCw /> Rechercher une mise à jour</button>}</div></section>;
}
export function UpdateBar() {
  const { update, later, next, updating } = usePwa();
  if (!update || later) return null;
  return <div className="glass update" role="status" data-testid="update"><AppWindow /><span><b>{update === 'ready' ? 'Mise à jour disponible' : 'Noxara a été mis à jour dans une autre fenêtre'}{next && next !== __APP_VERSION__ ? ` : version ${next}` : ''}</b><small>Le travail en cours est enregistré avant. Projets et réglages sont conservés.</small></span>
    <button type="button" className="btn" disabled={updating} onClick={() => usePwa.setState({ later: true })}>Plus tard</button><button type="button" className="btn pri" disabled={updating} onClick={() => void applyUpdate()}>{updating ? 'Mise à jour…' : 'Mettre à jour maintenant'}</button></div>;
}
