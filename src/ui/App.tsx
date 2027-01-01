import { Component, useEffect, useState, type ReactNode } from 'react';
import { engine } from '../state/engine';
import { dailyBackup, droppedFiles } from '../state/io';
import { setApp, toast, useApp } from '../state/store';
import { Dialogs } from './Dialogs';
import { Editor, goHome } from './Editor';
import { Home, openFiles } from './Home';
import { UpdateBar } from './Install';

class Guard extends Component<{ children: ReactNode }, { err: Error | null }> {
  state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) { return { err }; }
  componentDidCatch() { void engine.flush(); }
  render() { return this.state.err ? <main className="crash"><h1>L’affichage a rencontré une erreur</h1><p>Votre travail est enregistré sur cet appareil. Rechargez la page pour continuer.</p><pre>{this.state.err.message}</pre><button type="button" className="btn pri" onClick={() => location.reload()}>Recharger</button></main> : this.props.children; }
}
export function App() {
  const screen = useApp((s) => s.screen), busy = useApp((s) => s.busy), toasts = useApp((s) => s.toasts), [over, setOver] = useState(false);
  useEffect(() => {
    const ov = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); setOver(true); } }, out = (e: DragEvent) => { if (!e.relatedTarget) setOver(false); };
    const drop = (e: DragEvent) => { setOver(false); if (!e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); void droppedFiles(e.dataTransfer).then(openFiles).catch((x) => toast(`Lecture impossible : ${x?.message ?? x}`, 'error')); };
    addEventListener('dragover', ov); addEventListener('dragleave', out); addEventListener('drop', drop);
    // Le bouton « retour » du navigateur ramène à la galerie au lieu de quitter le site.
    const pop = () => { if (engine.rec) void goHome(); };
    addEventListener('popstate', pop);
    return () => { removeEventListener('dragover', ov); removeEventListener('dragleave', out); removeEventListener('drop', drop); removeEventListener('popstate', pop); };
  }, []);
  useEffect(() => { if (screen !== 'editor') return; const t = setTimeout(() => void dailyBackup(), 20000); return () => clearTimeout(t); }, [screen]);
  const theme = useApp((s) => s.theme);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => { if (screen === 'editor' && history.state?.nxts !== 1) history.pushState({ nxts: 1 }, ''); }, [screen]);
  return <Guard>{screen === 'home' ? <Home /> : engine.rec ? <Editor /> : null}<Dialogs /><UpdateBar />
    {over && <div className="dropzone">Déposez un pack, des images ou un projet .nxts</div>}
    {busy && <div className="busy" role="status"><div><p>{busy.text}</p><progress max={1} value={busy.progress} /></div></div>}
    <div className="toasts" aria-live="polite">{toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`}><span>{t.text}</span>{t.action && <button type="button" onClick={() => { t.action!.run(); setApp({ toasts: useApp.getState().toasts.filter((x) => x.id !== t.id) }); }}>{t.action.label}</button>}</div>)}</div>
  </Guard>;
}
