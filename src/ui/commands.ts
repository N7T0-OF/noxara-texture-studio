import { engine } from '../state/engine';
import { openDialog, setApp, toast, type PanelTab } from '../state/store';
import { tools } from '../state/tools';
import { view2d } from './View2D';
import { view3d } from './View3D';

const tab = (t: PanelTab) => () => setApp({ tab: t, panelOpen: true, brushOpen: false });
/** Commandes de la recherche rapide : [libellé, action, raccourci]. */
export const COMMANDS: [string, () => unknown, string?][] = [
  ['Exporter le pack', () => openDialog('export'), 'Ctrl E'], ['Installer dans Minecraft', () => openDialog('export')], ['Enregistrer maintenant', () => engine.flush().then(() => toast('Projet enregistré sur cet appareil.', 'ok')), 'Ctrl S'],
  ['Studio 2D', () => setApp({ view: '2d' }), 'Alt 1'], ['Studio 3D', () => setApp({ view: '3d' }), 'Alt 2'], ['2D et 3D côte à côte', () => setApp({ view: 'split' }), 'Alt 3'],
  ['Ouvrir les calques', tab('layers')], ['Ouvrir la bibliothèque', tab('library')], ['Ouvrir l’éditeur de modèle', tab('model')], ['Ouvrir les propriétés et l’animation', tab('props')], ['Ouvrir l’historique et les versions', tab('history')],
  ['Changer la résolution', () => openDialog('resize')], ['Changer de version de Minecraft', () => openDialog('vanilla')], ['Paramètres et stockage', () => openDialog('settings')], ['Commandes gestuelles', () => openDialog('gestures')], ['Raccourcis clavier', () => openDialog('help')],
  ['Atelier de textures : palette, contour, raccord, motif', () => openDialog('fx')], ['Comparer en détail avec l’original', () => openDialog('compare')], ['Frise d’animation', () => setApp({ timeline: true })],
  ['Recentrer la vue', () => { view2d.fit(); view3d.go('reset'); }, 'F'], ['Revenir à l’original', () => engine.tex && engine.resetDoc(engine.tex)], ['Copier', () => tools.copy(), 'Ctrl C'], ['Coller', () => tools.paste(), 'Ctrl V'], ['Plein écran du canevas', () => setApp({ hideUi: true }), 'Tab'],
];
