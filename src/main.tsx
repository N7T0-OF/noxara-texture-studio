import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import './styles.css';
import { App } from './ui/App';
import { goHome } from './ui/Editor';
import { engine } from './state/engine';
import { app, setApp } from './state/store';
import { startPwa, startUpdates } from './state/pwa';
import { tools } from './state/tools';
import { view3d } from './ui/View3D';
import { view2d } from './ui/View2D';

// Accès de diagnostic, utilisé par les tests de bout en bout.
Object.assign(window, { nxts: { engine, app, setApp, tools, view3d, view2d } });
createRoot(document.getElementById('root')!).render(<App />);

void startPwa(goHome);
if (import.meta.env.PROD) void startUpdates();
