import { useState } from 'react';
import { Box, ClipboardCopy, ClipboardPaste, Copy, Download, FileImage, FlipHorizontal2, FlipVertical2, FolderInput, Hand, HardDrive, History, ImagePlus, Info, Keyboard, PackageOpen, Save, Scaling, Scissors, Settings, SquareSplitHorizontal, Trash2, Upload, X } from 'lucide-react';
import { encodePNG } from '../core/png';
import { duplicateLayer } from '../core/layers';
import { engine } from '../state/engine';
import { decodeImage, download, exportProject, imageToLayer, pickFiles } from '../state/io';
import { openDialog, setApp, toast, useApp, type PanelTab } from '../state/store';
import { SPACES, saveSpace, useSpace, type Layout } from './workspace';
import { tools } from '../state/tools';
import { Dialog, Floating, Rename, Seg, Select, Slider, Toggle } from './bits';
import { fingerPaints } from './gestures';
import { openFiles } from './Home';
import { InstallAct } from './Install';

const fail = (e: unknown) => toast((e as Error).message || String(e), 'error');
type Tab = 'add' | 'canvas' | 'share' | 'prefs' | 'help';
export const BACKGROUNDS = ['#3b4454', '#16181d', '#6b7280', '#d8dbe2', '#ffffff', '#87b5e8', '#2f4a35', '#4a2f45'];
/** Fond de l'espace de travail : n'apparaît jamais dans les textures ni dans l'export. */
export function Background() {
  const bg = useApp((s) => s.bg);
  return <div className="bgrow"><span>Couleur du fond</span><div className="pal">{BACKGROUNDS.map((c) => <button key={c} type="button" aria-label={`Fond ${c}`} aria-pressed={bg === c} className={bg === c ? 'on' : ''} style={{ background: c }} onClick={() => setApp({ bg: c })} />)}<input type="color" aria-label="Autre couleur de fond" value={bg} onChange={(e) => setApp({ bg: e.target.value })} /></div></div>;
}
function Guide() {
  const g = useApp((s) => s.guide), set = (p: Partial<typeof g>) => setApp({ guide: { ...g, ...p } });
  return <div className="sub"><Select label="Espacement" value={String(g.size)} options={['1', '2', '4', '8', '16', '32'].map((v) => [v, v === '1' ? 'Chaque pixel' : `Tous les ${v} pixels`])} onChange={(v) => set({ size: +v })} />
    <Slider label="Opacité" value={g.opacity} min={0.05} onChange={(opacity) => set({ opacity })} /><Slider label="Épaisseur" value={g.width} min={0.5} max={4} step={0.5} fmt={(v) => `${v} px`} onChange={(width) => set({ width })} />
    <div className="row"><span className="grow">Couleur du guide</span><input type="color" aria-label="Couleur du guide" value={g.color} onChange={(e) => set({ color: e.target.value })} /></div></div>;
}
/** Espaces de travail : dispositions toutes prêtes, et celles de l'utilisateur. */
function Spaces() {
  const list = useApp((s) => s.spaces), [name, setName] = useState('');
  return <div className="spaces"><span>Espace de travail</span><div className="row wrap">{SPACES.map(([n, l]) => <button key={n} type="button" className="chip" onClick={() => useSpace(l)}>{n}</button>)}{list.map((e) => <span key={e.name} className="chip mine"><button type="button" onClick={() => useSpace(e.layout as Layout)}>{e.name}</button><button type="button" aria-label={`Supprimer l’espace ${e.name}`} onClick={() => setApp({ spaces: list.filter((k) => k !== e) })}><X /></button></span>)}</div>
    <form className="row" onSubmit={(e) => { e.preventDefault(); saveSpace(name); setName(''); }}><input className="grow" aria-label="Nom du nouvel espace" placeholder="Nommer la disposition actuelle" maxLength={30} value={name} onChange={(e) => setName(e.target.value)} /><button type="submit" className="btn" disabled={!name.trim()}>Enregistrer</button></form></div>;
}
export function ActionsPanel({ showTab }: { showTab: (t: PanelTab) => void }) {
  const s = useApp(), [tab, setTab] = useState<Tab>('canvas'), [ren, setRen] = useState(false), close = () => setApp({ menu: null }), go = (f: () => unknown) => () => { close(); void f(); };
  const act = (I: typeof Box, label: string, f: () => unknown, extra = '', id?: string) => <button type="button" className={`act ${extra}`} data-testid={id} onClick={go(f)}><I /> {label}</button>;
  return <Floating id="actions" title="Actions" className="menupop actions" onClose={close}>
    <Seg label="Rubrique" value={tab} onChange={setTab} options={[['add', 'Ajouter'], ['canvas', 'Toile'], ['share', 'Partager'], ['prefs', 'Préf.'], ['help', 'Aide']]} />
    {tab === 'add' && <>
      {act(Upload, 'Importer un pack, des images ou un projet', async () => openFiles(await pickFiles({ accept: '.zip,.png,.nxts,.jar,image/png' })))}
      {act(FolderInput, 'Importer un dossier', async () => openFiles(await pickFiles({ folder: true })))}
      {act(ImagePlus, 'Insérer une image sur un calque', async () => { const [f] = await pickFiles({ accept: 'image/*', multiple: false }); if (f && engine.tex) try { await imageToLayer(engine.tex, await decodeImage(f.file), f.path.split('/').pop()!); } catch (e) { fail(e); } })}
      {act(Scissors, 'Couper', () => tools.cut())}{act(Copy, 'Copier', () => tools.copy())}{act(ClipboardCopy, 'Copier tous les calques', () => tools.copy(true))}{act(ClipboardPaste, 'Coller', () => tools.paste())}
      {act(Trash2, 'Effacer le calque actif', () => tools.clear('Calque vidé'), 'bad')}</>}
    {tab === 'canvas' && <>
      {act(Scaling, 'Changer la résolution', () => openDialog('resize'))}
      {act(SquareSplitHorizontal, 'Comparer en détail avec l’original', () => openDialog('compare'))}
      <Toggle label="Guide de dessin" hint="Grille posée sur la texture et sur le modèle." on={s.guide.on} onChange={(on) => setApp({ guide: { ...s.guide, on } })} />{s.guide.on && <Guide />}
      <Toggle label="Grille de pixels" on={s.grid} onChange={(grid) => setApp({ grid })} /><Toggle label="Arêtes et contours UV" on={s.edges} onChange={(edges) => setApp({ edges })} /><Toggle label="Mosaïque 3 × 3 en 2D" on={s.tile} onChange={(tile) => setApp({ tile })} />
      <Background />
      {act(FlipHorizontal2, 'Retourner horizontalement', () => tools.flip('h'))}{act(FlipVertical2, 'Retourner verticalement', () => tools.flip('v'))}
      {act(Info, 'Propriétés et animation', () => showTab('props'))}{act(History, 'Historique', () => showTab('history'))}</>}
    {tab === 'share' && <>
      <div className="proj"><Rename value={engine.rec!.name} editing={ren} setEditing={setRen} onDone={(name) => { engine.rec!.name = name; engine.touchRec(); setApp({}); }} />{!ren && <button type="button" className="link" onClick={() => setRen(true)}>Renommer</button>}</div>
      {act(Download, 'Exporter le pack', () => { engine.commitFloat(); openDialog('export'); }, 'sky', 'export')}
      {act(PackageOpen, 'Projet modifiable (.nxts)', () => engine.flush().then(() => exportProject(engine.rec!.id)).catch(fail))}
      {act(FileImage, 'Image PNG de cette texture', () => { const b = engine.tex && engine.display(engine.tex); if (b) download(new Blob([encodePNG(b) as BlobPart], { type: 'image/png' }), engine.tex!.split('/').pop()!); })}
      {act(Save, 'Enregistrer maintenant', () => engine.flush().then(() => toast('Projet enregistré sur cet appareil.', 'ok')))}</>}
    {tab === 'prefs' && <><Spaces />
      <Toggle label="Interface claire" on={s.theme === 'light'} onChange={(v) => setApp({ theme: v ? 'light' : 'dark' })} />
      <Toggle label="Interface main droite" hint="Place les curseurs de taille et d’opacité à droite." on={s.leftHanded} onChange={(leftHanded) => setApp({ leftHanded })} />
      <Toggle label="Contour du pinceau" on={s.cursor} onChange={(cursor) => setApp({ cursor })} />
      <Toggle label="Peindre avec le doigt" hint={fingerPaints(s) ? 'Désactivez pour dessiner au stylet seulement : le doigt déplace alors la vue.' : 'Le doigt déplace la vue, seul le stylet dessine.'} on={fingerPaints(s)} onChange={(v) => setApp({ fingerDraws: v ? 'always' : 'never' })} />
      <Slider label="Pression du stylet" value={s.pressureCurve} min={0.3} max={2.5} step={0.1} fmt={(v) => (v < 0.9 ? 'Douce' : v > 1.1 ? 'Ferme' : 'Linéaire')} onChange={(pressureCurve) => setApp({ pressureCurve })} />
      <Toggle label="Vignette de l’autre vue" on={s.pip} onChange={(pip) => setApp({ pip })} />
      {act(Keyboard, 'Personnaliser les raccourcis', () => openDialog('keys'))}{act(Hand, 'Commandes gestuelles', () => openDialog('gestures'))}{act(Settings, 'Paramètres et stockage', () => openDialog('settings'))}<InstallAct go={go} /></>}
    {tab === 'help' && <><InstallAct go={go} />{act(Keyboard, 'Raccourcis et gestes', () => openDialog('help'))}{act(HardDrive, 'Stockage et versions', () => openDialog('settings'))}<p className="note">Noxara Texture Studio {__APP_VERSION__}. Vos projets restent sur cet appareil.</p></>}
  </Floating>;
}
export function GesturesDialog() {
  const s = useApp(), g = s.gestures, set = (p: Partial<typeof g>) => setApp({ gestures: { ...g, ...p } });
  return <Dialog title="Commandes gestuelles">
    <section><h3>Dessin</h3><Select label="Peindre avec le doigt" value={s.fingerDraws} options={{ auto: 'Automatique : jusqu’au premier coup de stylet', always: 'Toujours', never: 'Jamais : stylet seulement' }} onChange={(fingerDraws) => setApp({ fingerDraws })} />
      <p className="note">{fingerPaints(s) ? 'Le doigt dessine.' : 'Le doigt déplace la vue. La paume posée sur l’écran ne dessine pas.'} {s.penSeen && s.fingerDraws === 'auto' && <button type="button" className="link" onClick={() => setApp({ penSeen: false })}>Oublier le stylet</button>}</p></section>
    <section><h3>Gestes</h3>
      <Toggle label="Annuler" hint="Toucher à deux doigts. Maintenez pour annuler en série." on={g.undo} onChange={(undo) => set({ undo })} /><Toggle label="Rétablir" hint="Toucher à trois doigts." on={g.redo} onChange={(redo) => set({ redo })} />
      <Toggle label="Pipette" hint="Doigt maintenu sur une couleur." on={g.pick} onChange={(pick) => set({ pick })} /><Toggle label="Copier et coller" hint="Trois doigts glissés vers le bas." on={g.menu} onChange={(menu) => set({ menu })} />
      <Toggle label="Effacer le calque" hint="Trois doigts frottés de gauche à droite." on={g.scrub} onChange={(scrub) => set({ scrub })} /><Toggle label="Plein écran" hint="Toucher à quatre doigts." on={g.full} onChange={(full) => set({ full })} />
      <Toggle label="Ajuster à l’écran" hint="Pincement rapide." on={g.quick} onChange={(quick) => set({ quick })} /></section>
  </Dialog>;
}
/** Menu du glissé à trois doigts. */
export function TouchMenu() {
  const m = useApp((s) => s.touchMenu);
  if (!m) return null;
  const go = (f: () => unknown) => () => { setApp({ touchMenu: null }); void f(); }, x = Math.min(innerWidth - 330, Math.max(8, m.x - 160)), y = Math.min(innerHeight - 130, Math.max(8, m.y - 40));
  return <div className="glass touchmenu" role="menu" aria-label="Copier et coller" style={{ left: x, top: y }}>
    {([['Couper', () => tools.cut()], ['Copier', () => tools.copy()], ['Tout copier', () => tools.copy(true)], ['Dupliquer', () => engine.edit('Calque dupliqué', engine.tex!, (d) => { const r = duplicateLayer(d.layers, d.activeId); return { layers: r.layers, activeId: r.id }; })], ['Couper-coller', async () => { tools.cut(); await tools.paste(); }], ['Coller', () => tools.paste()]] as [string, () => unknown][]).map(([l, f]) => <button key={l} type="button" role="menuitem" disabled={l === 'Coller' && !engine.clipboard} onClick={go(f)}>{l}</button>)}</div>;
}
