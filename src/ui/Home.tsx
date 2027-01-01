import { useEffect, useRef, useState } from 'react';
import { Copy, Download, FolderOpen, MoreVertical, Pencil, Plus, Settings, Trash2 } from 'lucide-react';
import { db, type ProjectRec } from '../state/db';
import { engine } from '../state/engine';
import { createProject, duplicateProject, exportProject, importProject, installVersion, pickFiles, planImport, type PickedFile } from '../state/io';
import { openDialog, setApp, toast, useApp } from '../state/store';
import { readMcmeta } from '../core/pack';
import { text } from '../core/zip';
import { Btn, Logo, Rename } from './bits';
import { InstallButtons, OfflineBadge } from './Install';

const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'à l’instant' : m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.round(m / 60)} h` : new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }); };
/** Ouvre un .nxts, ou crée un projet à partir d'un resource pack existant. */
export async function openFiles(files: PickedFile[]) {
  if (!files.length) return;
  try {
    const own = files.find((f) => /\.nxts$/i.test(f.path));
    if (own) { const id = await importProject(own.file); await engine.open(id); return; }
    if (!engine.rec) {
      const have = await db.vanillaList(), last = have.sort((a, b) => b.addedAt - a.addedAt)[0], plan = await planImport(files);
      const m = plan.items.find((i) => i.path === 'pack.mcmeta'), info = m && readMcmeta(text(await m.read()));
      const match = info && have.find((h) => h.format.major >= info.min && h.format.major <= info.max);
      const v = match ?? last ?? (await installVersion('1.21.1').catch(() => null));
      const id = await createProject(plan.title.replace(/\.(zip|jar)$/i, ''), info?.description ?? '', v);
      await engine.open(id);
    }
    openDialog('import', await planImport(files));
  } catch (e) { toast((e as Error).message, 'error'); }
}
export function Home() {
  const [list, setList] = useState<ProjectRec[] | null>(null);
  const load = () => void db.projects().then(setList, (e) => { setList([]); toast(`Stockage local indisponible : ${e?.message ?? e}. La navigation privée peut en être la cause.`, 'error'); });
  const busy = useApp((s) => s.busy);
  useEffect(load, [busy]);
  return <main className="home">
    <header><Logo size={34} /><h1>Galerie<small>Noxara Texture Studio</small></h1><span className="grow" /><OfflineBadge /><button type="button" className="btn pri" onClick={() => openDialog('new')} data-testid="new-project"><Plus /> Nouveau</button><Btn tip="Paramètres" onClick={() => openDialog('settings')}><Settings /></Btn></header>
    <div className="home-acts"><button type="button" className="btn" onClick={async () => openFiles(await pickFiles({ accept: '.nxts,.zip' }))}><FolderOpen /> Ouvrir un .nxts ou un pack .zip</button><button type="button" className="btn" onClick={async () => openFiles(await pickFiles({ folder: true }))}>Ouvrir un dossier</button><InstallButtons /></div>
    {list?.length === 0 && <section className="welcome"><h2>Peignez Minecraft, bloc par bloc</h2><p>Choisissez une version, ouvrez un bloc, dessinez sur son cube ou à plat, puis exportez un pack prêt à installer. Tout reste sur cet appareil, sans compte.</p></section>}
    <div className="grid">{list?.map((p) => <Card key={p.id} p={p} reload={load} />)}</div>
    <footer>Logiciel libre, non officiel et non approuvé par Mojang ou Microsoft.</footer>
  </main>;
}
function Card({ p, reload }: { p: ProjectRec; reload: () => void }) {
  const [menu, setMenu] = useState(false), [ren, setRen] = useState(false), ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!menu) return; const f = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setMenu(false); }; addEventListener('pointerdown', f); return () => removeEventListener('pointerdown', f); }, [menu]);
  const n = Object.values(p.tags).filter((t) => t.modified).length, go = (f: () => unknown) => async () => { setMenu(false); try { await f(); } catch (e) { toast((e as Error).message, 'error'); } reload(); };
  return <article className="card" data-testid="project"><button type="button" className="cover" aria-label={`Ouvrir ${p.name}`} onClick={() => engine.open(p.id).catch((e) => toast(e.message, 'error'))}>{p.thumb ? <img src={p.thumb} alt="" /> : <Logo size={72} />}</button>
    <div className="card-foot"><span className="txt"><Rename value={p.name} editing={ren} setEditing={setRen} onDone={(name) => void db.putProject({ ...p, name }).then(reload)} /><small>{p.version || 'Sans version'} · {n} texture{n > 1 ? 's' : ''} · {ago(p.updatedAt)}</small></span>
      <div ref={ref} className="menu-wrap"><Btn tip="Actions" className="sm" aria-expanded={menu} onClick={() => setMenu(!menu)}><MoreVertical /></Btn>{menu && <div className="menu">
        <button type="button" onClick={go(() => setRen(true))}><Pencil /> Renommer</button><button type="button" onClick={go(() => duplicateProject(p.id))}><Copy /> Dupliquer</button><button type="button" onClick={go(() => exportProject(p.id))}><Download /> Exporter en .nxts</button>
        <button type="button" className="danger" onClick={() => { setMenu(false); setApp({ dialog: 'confirm', dialogData: { title: `Supprimer « ${p.name} » ?`, text: 'Le projet et tous ses calques seront effacés de cet appareil. Cette action est définitive.', ok: 'Supprimer', run: () => void db.deleteProject(p.id).then(reload) } }); }}><Trash2 /> Supprimer</button></div>}</div></div>
  </article>;
}
