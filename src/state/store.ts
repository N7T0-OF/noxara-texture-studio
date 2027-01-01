import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { DEFAULT_BRUSHES, type Brush } from '../core/brush';
import type { SelMode } from '../core/ops';
import type { Dir } from '../core/model';
import type { Category } from '../core/library';

export type Tool = 'brush' | 'smudge' | 'eraser' | 'select' | 'picker' | 'fill' | 'gradient' | 'move' | 'transform' | 'hand' | 'zoom';
export type ViewMode = '2d' | '3d' | 'split';
/** [libellé, action, désactivé, dangereux] */
export type MenuItem = [string, () => unknown, boolean?, boolean?];
export type LibCat = Category | 'all' | 'favs' | 'recent' | 'modified' | 'bad';
export type PanelTab = 'layers' | 'library' | 'model' | 'props' | 'history';
export interface Toast { id: number; text: string; kind: 'info' | 'error' | 'ok'; action?: { label: string; run: () => void } }

interface State {
  screen: 'home' | 'editor';
  /** Compteurs : les composants s'y abonnent, les données lourdes restent dans le moteur. */
  rev: { docs: number; library: number; model: number; sel: number; history: number; frame: number };
  saving: 'saved' | 'dirty' | 'saving' | 'error';
  toasts: Toast[];
  busy: { text: string; progress?: number } | null;
  dialog: string | null;
  dialogData: unknown;

  tool: Tool;
  view: ViewMode;
  compare: boolean;
  playing: boolean;
  activeFace: number | null;
  /** « model » : la vue 3D choisit et déplace les éléments au lieu de peindre. */
  mode3d: 'paint' | 'orbit' | 'model';
  gizmo: 'move' | 'size' | 'pivot';
  /** Pas des déplacements d'éléments, en seizièmes de bloc. */
  snap: number;
  panelOpen: boolean;
  tab: PanelTab;
  brushOpen: boolean;
  colorOpen: boolean;
  /** Panneau ouvert sous la barre du haut. */
  menu: 'actions' | 'adjust' | null;

  /** Plein écran : seuls le canevas et un bouton de retour restent. */
  hideUi: boolean;
  touchMenu: { x: number; y: number } | null;
  /** Menu contextuel. */
  ctx: { x: number; y: number; items: MenuItem[] } | null;
  libCat: LibCat;
  libQ: string;
  timeline: boolean;
  /** Blocs autour du modèle et éclairage de l'aperçu. */
  scene: 'single' | 'wall' | 'floor' | 'cube' | 'build';
  light: 'full' | 'shade' | 'night' | 'torch';
  /** Ressources cochées ; `null` hors du mode sélection. */
  picked: string[] | null;

  // Préférences conservées d'une session à l'autre.
  /** Espaces de travail enregistrés. */
  spaces: { name: string; layout: object }[];
  /** Raccourcis ajoutés : combinaison → libellé de la commande. */
  keys: Record<string, string>;
  primary: string;
  secondary: string;
  recent: string[];
  palette: string[];
  brushes: Brush[];
  brushId: string;
  eraserId: string;
  smudgeId: string;
  colorTab: 'disc' | 'classic' | 'harmony' | 'value' | 'palettes';
  /** Place choisie pour chaque panneau flottant ; absente : place d'origine. */
  pos: Record<string, { x: number; y: number }>;
  selShape: 'rect' | 'lasso' | 'wand';
  selMode: SelMode;
  tolerance: number;
  contiguous: boolean;
  sampleAll: boolean;
  gradKind: 'linear' | 'radial';
  gradTo: 'secondary' | 'transparent';
  gradDither: boolean;
  wrapMove: boolean;
  symX: boolean;
  symY: boolean;
  grid: boolean;
  tile: boolean;
  fullStrip: boolean;
  tint: boolean;
  shade: boolean;
  outer: 'show' | 'paint' | 'hide';
  ortho: boolean;
  pip: boolean;
  fingerDraws: 'auto' | 'always' | 'never';
  penSeen: boolean;
  pressureCurve: number;
  panelWidth: number;
  leftHanded: boolean;
  snapshots: boolean;
  theme: 'dark' | 'light';
  /** Couleur derrière le canevas et le modèle. */
  bg: string;
  cursor: boolean;
  edges: boolean;
  lockCam: boolean;
  guide: { on: boolean; size: number; opacity: number; width: number; color: string };
  gestures: { undo: boolean; redo: boolean; pick: boolean; menu: boolean; scrub: boolean; full: boolean; quick: boolean };
  libView: 'list' | 'grid';
  libSize: number;
  libStay: boolean;
  set: (p: Partial<State>) => void;
}
const PERSIST = ['primary', 'secondary', 'recent', 'palette', 'brushes', 'brushId', 'eraserId', 'smudgeId', 'colorTab', 'colorOpen', 'pos', 'selShape', 'selMode', 'tolerance', 'contiguous', 'sampleAll', 'gradKind', 'gradTo', 'gradDither', 'wrapMove', 'grid', 'tint', 'shade', 'ortho', 'pip', 'fingerDraws', 'penSeen', 'pressureCurve', 'panelWidth', 'leftHanded', 'snapshots', 'view', 'panelOpen', 'snap', 'theme', 'bg', 'cursor', 'edges', 'lockCam', 'guide', 'gestures', 'libView', 'libSize', 'libStay', 'spaces', 'keys'] as const;

export const useApp = create<State>()(persist((set) => ({
  screen: 'home', rev: { docs: 0, library: 0, model: 0, sel: 0, history: 0, frame: 0 }, saving: 'saved', toasts: [], busy: null, dialog: null, dialogData: null,
  tool: 'brush', view: '3d', compare: false, playing: false, activeFace: null, mode3d: 'paint', gizmo: 'move', snap: 1, panelOpen: innerWidth >= 1200, tab: 'layers', brushOpen: false, colorOpen: innerWidth >= 900, menu: null,
  primary: '#fb5591', secondary: '#38bdf8', recent: [], palette: [],
  brushes: DEFAULT_BRUSHES, brushId: 'pixel', eraserId: 'pixel', smudgeId: 'classic', colorTab: 'value', pos: {}, selShape: 'rect', selMode: 'replace', tolerance: 0.05, contiguous: true, sampleAll: true,
  gradKind: 'linear', gradTo: 'secondary', gradDither: false, wrapMove: false, symX: false, symY: false, grid: true, tile: false, fullStrip: false, tint: true, shade: true, outer: 'show', ortho: false, pip: true,
  fingerDraws: 'auto', penSeen: false, pressureCurve: 1, panelWidth: 300, leftHanded: false, snapshots: false, hideUi: false, touchMenu: null, ctx: null, libCat: 'blocks', libQ: '', picked: null, timeline: false, scene: 'single', light: 'full', libView: 'list', libSize: 72, libStay: false, spaces: [], keys: {}, theme: 'dark', bg: '#3b4454', cursor: true, edges: false, lockCam: false,
  guide: { on: false, size: 4, opacity: 0.5, width: 1, color: '#38bdf8' }, gestures: { undo: true, redo: true, pick: true, menu: true, scrub: true, full: true, quick: true },
  set: (p) => set(p),
}), {
  name: 'nxts-prefs', version: 1,
  partialize: (s) => Object.fromEntries(PERSIST.map((k) => [k, s[k]])) as unknown as State,
  merge: (p, c) => {
    const s = { ...c, ...(p as Partial<State>) };
    // Les pinceaux intégrés ajoutés par une mise à jour doivent apparaître chez les anciens utilisateurs.
    s.brushes = [...DEFAULT_BRUSHES.map((d) => s.brushes.find((b) => b.id === d.id) ?? d), ...s.brushes.filter((b) => !b.builtin)];
    return s;
  },
}));

export const app = () => useApp.getState();
export const setApp = (p: Partial<State>) => useApp.setState(p);
export const bump = (...k: (keyof State['rev'])[]) => useApp.setState((s) => { const rev = { ...s.rev }; for (const i of k) rev[i]++; return { rev }; });
let tid = 1;
export function toast(text: string, kind: Toast['kind'] = 'info', action?: Toast['action']) {
  const id = tid++;
  useApp.setState((s) => ({ toasts: [...s.toasts.filter((t) => t.text !== text).slice(-2), { id, text, kind, action }] }));
  setTimeout(() => useApp.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), action ? 7000 : kind === 'error' ? 6000 : 3200);
}
export const openDialog = (dialog: string, data: unknown = null) => setApp({ dialog, dialogData: data });
export const openMenu = (x: number, y: number, items: MenuItem[]) => setApp({ ctx: { x, y, items } });
export const closeDialog = () => setApp({ dialog: null, dialogData: null });
export const isStroke = (t: Tool) => t === 'brush' || t === 'eraser' || t === 'smudge';
/** Pinceau, gomme et estompe gardent chacun leur réglage. */
export const brushKey = (t: Tool) => (t === 'eraser' ? 'eraserId' : t === 'smudge' ? 'smudgeId' : 'brushId');
export const curBrush = (s = app()): Brush => s.brushes.find((b) => b.id === s[brushKey(s.tool)]) ?? s.brushes[0];
export function patchBrush(p: Partial<Brush>) { const b = curBrush(); setApp({ brushes: app().brushes.map((x) => (x.id === b.id ? { ...x, ...p } : x)) }); }
export function useColor(hex: string) { setApp({ recent: [hex, ...app().recent.filter((c) => c !== hex)].slice(0, 20) }); }
export type FaceRef = { dir: Dir; quad: number };
