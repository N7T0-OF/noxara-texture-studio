import { createRoot } from 'react-dom/client';
import '@fontsource-variable/hanken-grotesk';
import './styles.css';
import { App } from './ui/App';
import { engine } from './state/engine';
import { app, setApp, toast } from './state/store';
import { tools } from './state/tools';
import { view3d } from './ui/View3D';
import { view2d } from './ui/View2D';

// Accès de diagnostic, utilisé par les tests de bout en bout.
Object.assign(window, { nxts: { engine, app, setApp, tools, view3d, view2d } });
createRoot(document.getElementById('root')!).render(<App />);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('./sw.js').then((r) => r?.addEventListener('updatefound', () => {
    r.installing?.addEventListener('statechange', () => { if (r.waiting && navigator.serviceWorker.controller) toast('Une mise à jour est prête : elle s’appliquera au prochain chargement.'); });
  }), () => undefined);
}
