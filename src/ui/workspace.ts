import { app, setApp, toast } from '../state/store';

/** Ce qu'un espace de travail retient : la disposition, jamais le contenu du projet. */
export const LAYOUT = ['view', 'panelOpen', 'tab', 'brushOpen', 'colorOpen', 'pip', 'pos', 'panelWidth', 'timeline', 'scene', 'light', 'grid', 'edges', 'guide', 'libView', 'libSize', 'libStay', 'lockCam'] as const;
export type Layout = Partial<Pick<ReturnType<typeof app>, (typeof LAYOUT)[number]>>;
export const SPACES: [string, Layout][] = [
  ['Dessin', { view: '2d', tab: 'layers', panelOpen: true, pip: true, timeline: false, grid: true }],
  ['3D', { view: '3d', tab: 'layers', panelOpen: true, pip: true, timeline: false }],
  ['Modèles', { view: '3d', tab: 'model', panelOpen: true, timeline: false, edges: true }],
  ['Animations', { view: 'split', tab: 'layers', panelOpen: true, timeline: true }],
  ['Organisation', { view: '3d', tab: 'library', panelOpen: true, libView: 'grid', libStay: true, timeline: false }],
];
export const useSpace = (l: Layout) => setApp({ ...l, menu: null, hideUi: false, brushOpen: l.brushOpen ?? false });
export function saveSpace(name: string) {
  const s = app(), n = name.trim().slice(0, 30);
  if (!n) return;
  setApp({ spaces: [...s.spaces.filter((e) => e.name !== n), { name: n, layout: structuredClone(Object.fromEntries(LAYOUT.map((k) => [k, s[k]]))) as Layout }] });
  toast(`Espace « ${n} » enregistré.`, 'ok');
}
/** Écriture lisible d'une combinaison, identique à celle affichée dans l'aide. */
export function combo(e: { key: string; code?: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }): string | null {
  if (/^(Control|Shift|Alt|Meta|AltGraph|Dead|CapsLock|Process)$/.test(e.key)) return null;
  const names: Record<string, string> = { ' ': 'Espace', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Delete: 'Suppr', Enter: 'Entrée' };
  const k = names[e.key] ?? (e.altKey && /^(Key|Digit)/.test(e.code ?? '') ? e.code!.replace(/^(Key|Digit)/, '') : e.key.length === 1 ? e.key.toUpperCase() : e.key);
  return [(e.ctrlKey || e.metaKey) && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Maj', k].filter(Boolean).join(' ');
}
