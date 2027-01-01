import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, HardDriveDownload, Trash2 } from 'lucide-react';
import { frameSize } from '../core/animation';
import { checkSize, INTERPOLATIONS, resizeBuf, RESOLUTIONS, type Interp } from '../core/ops';
import { decodePNG, isPng } from '../core/png';
import { hexToRgb, rgbToHex, type Buf } from '../core/pixels';
import { modeler } from '../state/modeler';
import type { McVersion, VanillaIndex } from '../core/vanilla';
import { mergeable, type Report } from '../core/migrate';
import { db, type BackupRec, type VersionRec } from '../state/db';
import { composite } from '../core/layers';
import { allow, canInstall, clash, forgetFolder, install, packName, pickFolder, savedFolder } from '../state/install';
import { engine } from '../state/engine';
import { archiveVersion, backup, createProject, downloadBackup, restoreBackup, withBusy, decodeImage, exportPack, exportProject, installArchive, installFolder, installVersion, listVersions, pickFiles, planExport, renderIcon, runImport, setProjectVersion, versionReport, type Decision, type ExportMode, type ImportPlan } from '../state/io';
import { bump, closeDialog, openDialog, setApp, toast, useApp } from '../state/store';
import { encodePNG } from '../core/png';
import { Btn, BufThumb, Dialog, Select, Seg, Toggle } from './bits';
import { AppSection, InstallDialog } from './Install';
import { drawFlat } from './thumbs';
import { CompareDialog, FxDialog } from './Atelier';
import { GesturesDialog } from './Actions';
import { ApplyDialog, QuickDialog } from './Library';
import { COMMANDS } from './commands';
import { combo } from './workspace';
import { ModelJsonDialog, NewTexDialog, TexPickDialog } from './Model';

const fail = (e: unknown) => toast((e as Error).message || String(e), 'error');

/** Choix d'une version : téléchargée chez Mojang par le navigateur, ou lue dans un fichier local. */
function VersionPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const snap = useApp((s) => s.snapshots), [list, setList] = useState<McVersion[] | null>(null), [err, setErr] = useState(''), [have, setHave] = useState<VanillaIndex[]>([]);
  useEffect(() => { void db.vanillaList().then(setHave); listVersions(snap).then((l) => { setList(l); setErr(''); if (!value && l[0]) onChange(l[0].id); }).catch(() => setErr('Liste officielle injoignable. Les versions déjà chargées et les fichiers locaux restent utilisables.')); }, [snap]);
  const local = have.filter((h) => !list?.some((v) => v.id === h.id)), ok = new Set(have.map((h) => h.id));
  return <><label className="field"><span>Version de Minecraft</span><select value={value} onChange={(e) => onChange(e.target.value)} data-testid="version">
    {!value && <option value="">{err ? 'Aucune version disponible' : 'Chargement…'}</option>}
    {local.length > 0 && <optgroup label="Sur cet appareil">{local.map((h) => <option key={h.id} value={h.id}>{h.label}</option>)}</optgroup>}
    <optgroup label="Java Edition">{list?.map((v) => <option key={v.id} value={v.id}>{v.id}{ok.has(v.id) ? ' ✓ déjà chargée' : ''}</option>)}</optgroup></select></label>
    {err && <p className="issue warn">{err}</p>}
    <Toggle label="Proposer aussi les snapshots" on={snap} onChange={(snapshots) => setApp({ snapshots })} />
    <p className="note">Les textures viennent directement des serveurs de Mojang (25 à 45 Mo, une seule fois par version) et restent dans ce navigateur. {' '}
      <button type="button" className="link" onClick={async () => { const [f] = await pickFiles({ accept: '.jar,.zip', multiple: false }); if (f) try { const i = await installArchive(f.file, await archiveVersion(f.file)); setHave(await db.vanillaList()); onChange(i.id); } catch (e) { fail(e); } }}>Utiliser un .jar ou un .zip local</button>{' ou '}
      <button type="button" className="link" onClick={async () => { const l = await pickFiles({ folder: true }); if (l.length) try { const i = await installFolder(l, l[0].path.split('/')[0]); setHave(await db.vanillaList()); onChange(i.id); } catch (e) { fail(e); } }}>un dossier de ressources</button>.</p></>;
}
function NewProject() {
  const [name, setName] = useState('Mon Resource Pack'), [desc, setDesc] = useState(''), [v, setV] = useState('');
  const go = async (vanilla: boolean) => {
    try {
      const i = vanilla ? await installVersion(v) : null;
      const id = await createProject(name, desc, i, i ? undefined : { id: v, format: { major: 34, minor: 0 } });
      closeDialog();
      await engine.open(id);
    } catch (e) { fail(e); }
  };
  return <Dialog title="Nouveau projet" footer={<button type="button" className="btn pri" disabled={!v || !name.trim()} onClick={() => void go(true)} data-testid="create">Créer le projet</button>}>
    <label className="field"><span>Nom</span><input autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
    <label className="field"><span>Description affichée en jeu</span><input value={desc} maxLength={200} placeholder="Facultatif" onChange={(e) => setDesc(e.target.value)} /></label>
    <VersionPicker value={v} onChange={setV} />
  </Dialog>;
}
function VanillaDialog() {
  const [v, setV] = useState(engine.rec?.version ?? ''), [r, setR] = useState<{ to: VanillaIndex; rep: Report } | null>(null), [off, setOff] = useState<Set<string>>(new Set());
  const short = (p: string) => p.replace('assets/minecraft/', '');
  const look = async () => { try { const to = await installVersion(v); if (!engine.vanilla && !engine.files.size && !Object.keys(engine.rec!.tags).length) { closeDialog(); await setProjectVersion(to); return; } setOff(new Set()); setR({ to, rep: await versionReport(to) }); } catch (e) { fail(e); } };
  const go = async () => { const moves = r!.rep.moves.filter((m) => !off.has(m.from)); closeDialog(); try { await setProjectVersion(r!.to, moves); toast(`Projet passé en ${r!.to.label}.${moves.length ? ` ${moves.length} fichier(s) copié(s) au nouvel emplacement.` : ''}`, 'ok'); } catch (e) { fail(e); } };
  if (r) {
    const { rep } = r, bad = rep.issues.filter((i) => i.level !== 'info').length;
    return <Dialog title={`${engine.vanilla?.label ?? 'Projet'} → ${r.to.label}`} wide footer={<><button type="button" className="btn" onClick={() => setR(null)}>Autre version</button><button type="button" className="btn pri" onClick={() => void go()}>Passer en {r.to.label}</button></>}>
      <p>Rien n’est encore modifié. Une sauvegarde du projet sera faite avant le changement, et aucun fichier ne sera supprimé.</p>
      <dl className="stats"><dt>Format du pack</dt><dd>{rep.format[0] ?? '?'} → {rep.format[1]}</dd><dt>Vos fichiers compatibles</dt><dd>{rep.ok}</dd>{rep.custom > 0 && <><dt>Propres à votre pack</dt><dd>{rep.custom}</dd></>}{rep.format[0] != null && <><dt>Textures du jeu</dt><dd>{rep.added} ajoutée(s), {rep.removed} retirée(s)</dd></>}</dl>
      {rep.moves.length > 0 && <section><h3>Migration proposée <span>{rep.moves.length - off.size} sur {rep.moves.length}</span></h3><p className="note">Ces fichiers ont changé d’emplacement. Cochés, ils seront copiés avec leurs calques.</p><ul className="issues">{rep.moves.slice(0, 200).map((m) => <li key={m.from} className="issue info"><label className="row"><input type="checkbox" checked={!off.has(m.from)} onChange={() => { const s = new Set(off); if (!s.delete(m.from)) s.add(m.from); setOff(s); }} /><span><code>{short(m.from)}</code> → <code>{short(m.to)}</code> <small>{m.why}</small></span></label></li>)}</ul></section>}
      <section><h3>À vérifier {bad > 0 && <span>{bad}</span>}</h3>{rep.issues.length ? <ul className="issues">{rep.issues.slice(0, 120).map((i, k) => <li key={k} className={`issue ${i.level}`}><code>{short(i.path)}</code> {i.text}</li>)}{rep.issues.length > 120 && <li>et {rep.issues.length - 120} autres…</li>}</ul> : <p className="issue ok">Aucune ressource manquante ni modèle incompatible détecté.</p>}</section>
    </Dialog>;
  }
  return <Dialog title="Version de Minecraft" footer={<button type="button" className="btn pri" disabled={!v} onClick={() => void look()}>{engine.vanilla ? 'Analyser le changement' : 'Utiliser cette version'}</button>}>
    <p>Vos calques sont conservés. L’analyse vous montre ce qui change avant toute modification.</p><VersionPicker value={v} onChange={setV} /></Dialog>;
}
function ImportDialog({ plan: first }: { plan: ImportPlan }) {
  const [plan, setPlan] = useState(first), [cmp, setCmp] = useState<{ path: string; a: Buf | null; b: Buf | null } | null>(null), [n, setN] = useState(60);
  const conf = plan.items.filter((i) => i.conflict), fresh = plan.items.length - conf.length;
  const set = (d: Decision, path?: string) => setPlan({ ...plan, items: plan.items.map((i) => (i.conflict && (!path || i.path === path) ? { ...i, decision: (d === 'layer' && !i.path.endsWith('.png')) || (d === 'merge' && !mergeable(i.path)) ? i.decision : d } : i)) });
  const tree = plan.items.reduce<Record<string, number>>((m, i) => { const k = i.path.replace(/^assets\/([^/]+)\/([^/]+)(\/[^/]+)?\/.*$/, '$1 / $2$3').replace(/^([^/]+)$/, 'racine'); m[k] = (m[k] ?? 0) + 1; return m; }, {});
  const count = plan.items.filter((i) => i.decision !== 'skip').length;
  return <Dialog title={`Importer ${plan.title}`} wide footer={<><button type="button" className="btn" onClick={closeDialog}>Annuler</button><button type="button" className="btn pri" disabled={!count} onClick={async () => { closeDialog(); try { toast(`${await runImport(plan)} fichier(s) importé(s).`, 'ok'); } catch (e) { fail(e); } }}>Importer {count} fichier{count > 1 ? 's' : ''}</button></>}>
    {plan.meta && <p>« {plan.meta.description || 'Sans description'} » · format {plan.meta.min === plan.meta.max ? plan.meta.min : `${plan.meta.min} à ${plan.meta.max}`}{engine.rec && (plan.meta.min > engine.rec.format.major || plan.meta.max < engine.rec.format.major) && <span className="issue warn"> Ce pack ne vise pas {engine.rec.version} (format {engine.rec.format.major}).</span>}</p>}
    {plan.loose && <p className="note">Images isolées : chacune est associée à la texture Vanilla du même nom, sinon rangée dans textures/block.</p>}
    <div className="tree-sum">{Object.entries(tree).sort().map(([k, v]) => <span key={k}>{k} <b>{v}</b></span>)}</div>
    <p>{fresh} nouveau{fresh > 1 ? 'x' : ''} fichier{fresh > 1 ? 's' : ''}{conf.length > 0 && `, ${conf.length} différent${conf.length > 1 ? 's' : ''} du projet`}{plan.same > 0 && `, ${plan.same} identique${plan.same > 1 ? 's' : ''} (rien à faire)`}{plan.ignored.length > 0 && `, ${plan.ignored.length} ignoré(s)`}.</p>
    {conf.length > 0 && <section><h3>{conf.length} fichier{conf.length > 1 ? 's' : ''} déjà présent{conf.length > 1 ? 's' : ''}</h3><div className="row wrap"><span>Pour tous :</span><button type="button" className="chip" onClick={() => set('replace')}>Remplacer</button><button type="button" className="chip" onClick={() => set('skip')}>Ignorer</button><button type="button" className="chip" onClick={() => set('duplicate')}>Dupliquer</button><button type="button" className="chip" onClick={() => set('layer')}>Ajouter en calque</button></div>
      <ul className="conf">{conf.slice(0, n).map((i) => <li key={i.path}><code>{i.path.replace('assets/minecraft/', '')}</code>{i.edited && <em>retouchée</em>}<select aria-label={`Action pour ${i.path}`} value={i.decision} onChange={(e) => set(e.target.value as Decision, i.path)}><option value="replace">Remplacer{i.edited ? ' (calques perdus)' : ''}</option><option value="skip">Ignorer</option><option value="duplicate">Dupliquer</option>{mergeable(i.path) && engine.files.has(i.path) && <option value="merge">Fusionner les entrées</option>}{i.path.endsWith('.png') && <option value="layer">Ajouter en calque</option>}</select>
        {i.path.endsWith('.png') && <button type="button" className="link" onClick={async () => { const d = await i.read(); setCmp({ path: i.path, a: await engine.preview(i.path), b: isPng(d) ? decodePNG(d) : null }); }}>Comparer</button>}</li>)}</ul>{conf.length > n && <button type="button" className="link" onClick={() => setN(n + 200)}>Afficher plus</button>}
      {cmp && <figure className="cmp"><div><BufThumb b={cmp.a} size={160} /><figcaption>Dans le projet · {cmp.a?.w}×{cmp.a?.h}</figcaption></div><div><BufThumb b={cmp.b} size={160} /><figcaption>À importer · {cmp.b?.w}×{cmp.b?.h}</figcaption></div></figure>}</section>}
  </Dialog>;
}
function ExportDialog({ keys }: { keys: string[] | null }) {
  const [mode, setMode] = useState<ExportMode>(keys ? 'selection' : [...engine.files.values()].some((f) => !f.own) ? 'full' : 'changes'), [desc, setDesc] = useState(engine.rec!.description), [icon, setIcon] = useState<Buf | null>(null), [dir, setDir] = useState<Awaited<ReturnType<typeof savedFolder>>>(null);
  const p = planExport(mode, keys ?? undefined), errs = p.issues.filter((i) => i.level === 'error').length, warns = p.issues.filter((i) => i.level === 'warn').length;
  const setIc = (b: Uint8Array) => { engine.rec!.icon = b; engine.touchRec(); setIcon(decodePNG(b)); };
  useEffect(() => { void savedFolder().then(setDir); void (async () => setIcon(decodePNG(engine.rec!.icon ?? (await renderIcon()))))(); }, []);
  const ready = () => { engine.rec!.description = desc; engine.touchRec(); };
  const put = async (s: NonNullable<typeof dir>) => { try { const r = await install(s, mode, keys ?? undefined); openDialog('installed', { ...r, dir: s.dir.name }); } catch (e) { fail(e); } };
  const go = async () => {
    try {
      const s = dir ?? (await pickFolder());
      if (!s) return;
      setDir(s);
      if (!(await allow(s))) { toast('Accès au dossier refusé : rien n’a été écrit. Le ZIP reste disponible.', 'error'); return; }
      ready();
      if (await clash(s)) { openDialog('confirm', { title: `Remplacer ${packName()} ?`, text: `Un fichier de ce nom existe déjà dans « ${s.dir.name} » et ne vient pas de cette application. Son contenu sera perdu.`, ok: 'Remplacer', run: () => void put(s) }); return; }
      closeDialog();
      await put(s);
    } catch (e) { fail(e); }
  };
  return <Dialog title="Exporter" wide footer={<><button type="button" className="btn" onClick={() => { closeDialog(); void engine.flush().then(() => exportProject(engine.rec!.id)).catch(fail); }}>Projet modifiable (.nxts)</button>{canInstall() && <button type="button" className="btn" data-testid="install" onClick={() => void go()}><HardDriveDownload /> Installer dans Minecraft</button>}<button type="button" className="btn pri" data-testid="export-zip" onClick={() => { ready(); closeDialog(); exportPack(mode, keys ?? undefined).then(() => openDialog('installed', { name: packName() }), fail); }}>{errs ? 'Exporter malgré tout' : 'Exporter le pack .zip'}</button></>}>
    <div className="exp"><div className="icon"><BufThumb b={icon} size={96} /><button type="button" className="link" onClick={async () => { const [f] = await pickFiles({ accept: 'image/*', multiple: false }); if (f) try { const i = await decodeImage(f.file); setIc(encodePNG(i.w === i.h && i.w <= 512 ? i : resizeBuf(i, 128, 128, 'area'))); } catch (e) { fail(e); } }}>Choisir une image</button><button type="button" className="link" onClick={async () => setIc(await renderIcon())}>Rendu de « {engine.res?.name} »</button></div>
      <div className="grow"><label className="field"><span>Description en jeu</span><input value={desc} maxLength={200} placeholder={engine.rec!.name} onChange={(e) => setDesc(e.target.value)} /></label>
        <Seg label="Contenu" value={mode} onChange={setMode} options={[['changes', 'Modifications'], ['full', 'Pack complet'], ...(keys ? [['selection', `Sélection (${keys.length})`] as [ExportMode, string]] : [])]} />
        <p className="note">{mode === 'full' ? 'Tout le pack importé, avec vos retouches par-dessus. Les fichiers non modifiés sont recopiés à l’identique.' : mode === 'selection' ? 'Les ressources cochées, avec les modèles dont elles dépendent.' : 'Uniquement vos textures et modèles modifiés. Minecraft complète avec ses propres ressources.'} Les textures Vanilla intactes ne sont jamais incluses.</p>
        <p>{p.edited} modifié{p.edited > 1 ? 's' : ''}{mode !== 'changes' && `, ${p.imported} repris du pack importé`} · Minecraft {engine.rec!.version}, format {engine.rec!.format.major}</p>
        {canInstall() && !dir && /Windows/.test(navigator.userAgent) && <p className="note">Installation directe : Chrome et Edge refusent le dossier <code>%APPDATA%\.minecraft</code>. Elle fonctionne si votre instance est ailleurs (Prism, CurseForge, dossier de jeu personnalisé). Sinon, prenez le ZIP.</p>}
        {canInstall() && dir && <p className="note">Dossier d’installation : « {dir.dir.name} ». <button type="button" className="link" onClick={() => void pickFolder().then((s) => s && setDir(s), fail)}>Changer</button> · <button type="button" className="link" onClick={() => void forgetFolder().then(() => setDir(null))}>Oublier</button></p>}</div></div>
    <section><h3>Vérifications {p.issues.length > 0 && <span>{errs} erreur{errs > 1 ? 's' : ''}, {warns} avertissement{warns > 1 ? 's' : ''}</span>}</h3>{p.issues.length ? <ul className="issues">{p.issues.slice(0, 80).map((i, k) => <li key={k} className={`issue ${i.level}`}>{i.path && <code>{i.path.replace('assets/minecraft/', '')}</code>} {i.text}</li>)}{p.issues.length > 80 && <li>et {p.issues.length - 80} autres…</li>}</ul> : <p className="issue ok">Chemins, dimensions, modèles et métadonnées : aucun problème détecté.</p>}</section>
  </Dialog>;
}
/** Après l'export : ce qui a réellement été fait, puis les gestes qui restent à faire dans le jeu. */
function Installed({ name, size, dir }: { name: string; size?: number; dir?: string }) {
  const win = /Windows/.test(navigator.userAgent), mac = /Macintosh/.test(navigator.userAgent) && !navigator.maxTouchPoints, path = win ? '%APPDATA%\\.minecraft\\resourcepacks' : mac ? '~/Library/Application Support/minecraft/resourcepacks' : '~/.minecraft/resourcepacks';
  return <Dialog title={dir ? 'Pack installé' : 'Pack téléchargé'} footer={<button type="button" className="btn pri" onClick={closeDialog}>Terminé</button>}>
    {dir ? <p>{name} ({Math.max(1, Math.round(size! / 1024))} Ko) a été écrit dans « {dir} », puis relu pour vérification.</p> : <><p>{name} est dans vos téléchargements. Déplacez-le, sans le décompresser, dans ce dossier :</p><div className="row"><code className="grow">{path}</code><button type="button" className="chip" onClick={() => void navigator.clipboard?.writeText(path).then(() => toast('Chemin copié.', 'ok'))}>Copier</button></div><p className="note">{win ? 'Touche Windows + R, collez ce chemin, puis Entrée. ' : ''}Dans Minecraft, le bouton « Ouvrir le dossier des packs » y mène aussi.</p></>}
    <ol className="steps"><li>Dans Minecraft : Options, puis Packs de ressources.</li><li>Passez « {name.replace(/\.zip$/, '')} » dans les packs sélectionnés, puis Terminé.</li><li>Pack déjà actif ? F3 + T recharge les textures.</li></ol></Dialog>;
}
function ResizeDialog() {
  const d = engine.doc!, f = frameSize(d.w, d.h, d.anim), [w, setW] = useState(f.fw), [h, setH] = useState(f.fh), [mode, setMode] = useState<Interp>('nearest'), [scope, setScope] = useState<'one' | 'res'>('one'), [link, setLink] = useState(true);
  const a = useRef<HTMLCanvasElement>(null), b = useRef<HTMLCanvasElement>(null), ratio = f.fh / f.fw, ok = w >= 1 && h >= 1 && w <= 4096 && h <= 4096;
  const width = (x: number) => { setW(x); if (link) setH(Math.max(1, Math.round(x * ratio))); };
  useEffect(() => {
    const src = engine.display(d.path)!, one = { ...src, id: 'p', rev: 0, h: f.fh, data: src.data.slice(0, f.fw * f.fh * 4) };
    if (f.fw !== src.w) return;
    drawFlat(a.current!, one);
    const t = setTimeout(() => { if (ok) drawFlat(b.current!, resizeBuf(one, w, h, mode)); }, 60);
    return () => clearTimeout(t);
  }, [w, h, mode]);
  const issues = checkSize(d.path, w, h * f.count, d.anim ?? (f.count > 1 ? { frametime: 1, interpolate: false, frames: [] } : null), engine.vanillaSize(d.path));
  const texs = scope === 'one' ? [d.path] : engine.res!.textures;
  return <Dialog title="Résolution de la texture" wide footer={<><button type="button" className="btn" onClick={closeDialog}>Annuler</button><button type="button" className="btn pri" disabled={!ok || issues.some((i) => i.level === 'error')} onClick={async () => { closeDialog(); for (const p of texs) { await engine.loadTexture(p); const s = engine.ensureDoc(p); if (!s) continue; const g = frameSize(s.w, s.h, s.anim); engine.resize(p, p === d.path ? w : Math.max(1, Math.round((g.fw * w) / f.fw)), p === d.path ? h : Math.max(1, Math.round((g.fh * h) / f.fh)), mode); } }}>Appliquer</button></>}>
    <div className="chips" role="group" aria-label="Résolutions">{RESOLUTIONS.map((r) => <button key={r} type="button" className={w === r ? 'on' : ''} aria-pressed={w === r} onClick={() => width(r)}>{r} × {Math.round(r * ratio)}</button>)}</div>
    <div className="row"><label className="field"><span>Largeur</span><input type="number" min={1} max={4096} value={w} onChange={(e) => width(+e.target.value)} /></label><label className="field"><span>Hauteur{f.count > 1 && ' d’une image'}</span><input type="number" min={1} max={4096} value={h} onChange={(e) => { setH(+e.target.value); if (link) setW(Math.max(1, Math.round(+e.target.value / ratio))); }} /></label></div>
    <Toggle label="Garder les proportions" on={link} onChange={setLink} /><Select label="Interpolation" value={mode} options={INTERPOLATIONS} onChange={setMode} />
    {engine.res!.textures.length > 1 && <Seg label="Portée" value={scope} onChange={setScope} options={[['one', 'Cette texture'], ['res', `Les ${engine.res!.textures.length} textures de ${engine.res!.name}`]]} />}
    <figure className="cmp"><div><canvas ref={a} width={320} height={320} className="thumb check" /><figcaption>Avant · {f.fw}×{f.fh}</figcaption></div><div><canvas ref={b} width={320} height={320} className="thumb check" /><figcaption>Après · {w}×{h}</figcaption></div></figure>
    {issues.map((i) => <p key={i.text} className={`issue ${i.level}`}>{i.text}</p>)}<p className="note">Tous les calques et masques sont redimensionnés séparément. L’opération est annulable.</p>
  </Dialog>;
}
const mo = (n: number) => (n < 1e6 ? `${Math.max(n ? 1 : 0, Math.round(n / 1e3))} Ko` : `${(n / 1e6).toFixed(1).replace('.', ',')} Mo`);
/** Place occupée par projet, sauvegardes et versions de Minecraft, avec de quoi la libérer. */
function Storage() {
  const [van, setVan] = useState<VanillaIndex[]>([]), [use, setUse] = useState<StorageEstimate>({}), [kept, setKept] = useState<boolean | null>(null), [proj, setProj] = useState<{ id: string; name: string; layers: number; files: number; versions: number }[]>([]), [bks, setBks] = useState<BackupRec[]>([]);
  const load = () => { void db.vanillaList().then(setVan); void db.backups().then(setBks); void Promise.all([db.projects(), db.usage()]).then(([l, u]) => setProj(l.map((p) => ({ id: p.id, name: p.name, ...(u[p.id] ?? { layers: 0, files: 0, versions: 0 }) })))); void navigator.storage?.estimate?.().then(setUse); void navigator.storage?.persisted?.().then(setKept); };
  useEffect(load, []);
  const when = (t: number) => new Date(t).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return <><section><h3>Stockage local</h3><p>{use.usage != null ? `${(use.usage / 1e6).toFixed(0)} Mo utilisés${use.quota ? ` sur ${(use.quota / 1e9).toFixed(0)} Go autorisés` : ''}.` : ''} {kept === false && <button type="button" className="link" onClick={async () => setKept((await navigator.storage.persist?.()) ?? null)}>Demander un stockage permanent</button>}{kept && 'Le navigateur ne l’effacera pas de lui-même.'}</p>
      <ul className="conf">{proj.map((p) => <li key={p.id}><span>{p.name}</span><small>{mo(p.layers)} de calques · {mo(p.files)} de fichiers · {mo(p.versions)} d’anciennes versions</small></li>)}
        {van.map((v) => <li key={v.id}><span>Minecraft {v.label}</span><small>{Object.keys(v.textures).length} textures · {mo(v.size)}</small><Btn tip={`Supprimer les ressources ${v.label}`} className="sm" disabled={engine.rec?.version === v.id} onClick={async () => { await db.deleteVanilla(v.id); load(); }}><Trash2 /></Btn></li>)}</ul></section>
    <section><h3>Sauvegardes <span>{bks.length}</span></h3><p className="note">Copies complètes, faites une fois par jour et avant chaque import, fusion ou changement de version. Restaurer crée un nouveau projet.</p>
      {engine.rec && <div className="row"><button type="button" className="btn" onClick={() => void withBusy('Sauvegarde…', () => backup('Manuelle', false)).then(() => { load(); toast('Sauvegarde créée sur cet appareil.', 'ok'); }, fail)}>Sauvegarder « {engine.rec.name} »</button></div>}
      <ul className="conf">{bks.map((b) => <li key={b.id}><span>{b.name}</span><small>{b.label} · {when(b.at)} · {mo(b.size)}</small><button type="button" className="link" onClick={async () => { try { const id = await restoreBackup(b); closeDialog(); await engine.open(id); toast('Sauvegarde ouverte dans un nouveau projet.', 'ok'); } catch (e) { fail(e); } }}>Restaurer</button><Btn tip="Télécharger" className="sm" onClick={() => void downloadBackup(b)}><Download /></Btn><Btn tip="Supprimer la sauvegarde" className="sm" onClick={async () => { await db.deleteBackup(b.id); load(); }}><Trash2 /></Btn></li>)}</ul></section></>;
}
function SettingsDialog() {
  const s = useApp();
  return <Dialog title="Paramètres et stockage" wide>
    <section><h3>Interface</h3><p className="note">Les réglages de dessin et d’affichage sont dans Actions, onglet Préf.</p><div className="row wrap"><button type="button" className="btn" onClick={() => openDialog('gestures')}>Commandes gestuelles</button><button type="button" className="btn" disabled={!Object.keys(s.pos).length} onClick={() => setApp({ pos: {}, panelWidth: 300 })}>Remettre les panneaux à leur place</button></div></section>
    <AppSection />
    <Storage />
    <p className="note">Noxara Texture Studio {__APP_VERSION__}. Vos projets ne quittent jamais cet appareil. Logiciel non officiel, sans lien avec Mojang ni Microsoft.</p>
  </Dialog>;
}
const KEYS: [string, string][] = [['B / S / E', 'Pinceau / estompe / gomme'], ['M, L, W', 'Sélection : rectangle, lasso, baguette'], ['I ou Alt', 'Pipette'], ['G / D', 'Pot de peinture / dégradé'], ['V / T', 'Déplacer / transformer'], ['H ou Espace', 'Déplacer la vue'], ['[ et ]', 'Taille du pinceau'], ['0 à 9', 'Opacité'], ['X', 'Échanger les couleurs'], ['1, 2, 3 avec Alt', 'Vue 2D, 3D, côte à côte'], ['C', 'Comparer avec l’original (maintenir)'], ['Ctrl Z / Ctrl Maj Z', 'Annuler / rétablir'], ['Ctrl C, X, V, A, D', 'Copier, couper, coller, tout sélectionner, désélectionner'], ['Ctrl Maj I', 'Inverser la sélection'], ['Suppr', 'Effacer la sélection'], ['Entrée / Échap', 'Appliquer / annuler la transformation'], ['Maj clic', 'Ligne droite depuis le dernier point'], ['Tab', 'Masquer l’interface'], ['Ctrl E / Ctrl S', 'Exporter / sauvegarder'], ['F', 'Recentrer la vue'], ['← / →', 'Ressource précédente / suivante'], ['Ctrl K', 'Chercher une ressource ou une commande']];
const Help = () => <Dialog title="Raccourcis et gestes" footer={<button type="button" className="btn" onClick={() => openDialog('keys')}>Personnaliser les raccourcis</button>}><dl className="keys">{KEYS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl><h3>Au doigt</h3><dl className="keys"><div><dt>Deux doigts</dt><dd>Zoomer, déplacer et pivoter le canevas ; tourner le modèle en 3D</dd></div><div><dt>Toucher à deux doigts</dt><dd>Annuler ; maintenir pour annuler en série</dd></div><div><dt>Toucher à trois doigts</dt><dd>Rétablir</dd></div><div><dt>Doigt maintenu</dt><dd>Pipette</dd></div><div><dt>Trois doigts vers le bas</dt><dd>Copier, couper, coller</dd></div><div><dt>Trois doigts frottés</dt><dd>Effacer le calque</dd></div><div><dt>Toucher à quatre doigts</dt><dd>Plein écran</dd></div><div><dt>Pincement rapide</dt><dd>Ajuster à l’écran</dd></div><div><dt>En 3D, hors du bloc</dt><dd>Un doigt tourne la caméra</dd></div></dl></Dialog>;
function Confirm({ title, text, ok, run }: { title: string; text: string; ok: string; run: () => void }) { return <Dialog title={title} footer={<><button type="button" className="btn" onClick={closeDialog}>Annuler</button><button type="button" className="btn pri" autoFocus onClick={() => { closeDialog(); run(); }}>{ok}</button></>}><p>{text}</p></Dialog>; }

/** Ajoute une combinaison à n'importe quelle commande. Les raccourcis d'origine restent, sauf si l'on reprend leur touche. */
function KeysDialog() {
  const keys = useApp((s) => s.keys), [wait, setWait] = useState<string | null>(null), [q, setQ] = useState(''), of = (n: string) => Object.keys(keys).find((k) => keys[k] === n), del = (n: string) => setApp({ keys: Object.fromEntries(Object.entries(keys).filter(([, v]) => v !== n)) });
  useEffect(() => {
    if (!wait) return;
    const f = (e: KeyboardEvent) => { e.preventDefault(); e.stopImmediatePropagation(); if (e.key === 'Escape') { setWait(null); return; } const c = combo(e); if (!c) return; setApp({ keys: { ...Object.fromEntries(Object.entries(keys).filter(([, v]) => v !== wait)), [c]: wait } }); setWait(null); };
    addEventListener('keydown', f, true);
    return () => removeEventListener('keydown', f, true);
  }, [wait, keys]);
  const list = COMMANDS.filter((c) => c[0].toLowerCase().includes(q.toLowerCase()));
  return <Dialog title="Personnaliser les raccourcis" footer={<button type="button" className="btn" disabled={!Object.keys(keys).length} onClick={() => setApp({ keys: {} })}>Tout réinitialiser</button>}>
    <p className="note">Choisissez une commande puis appuyez sur la combinaison voulue. Elle passe avant le raccourci d’origine de cette touche. Le navigateur garde les siennes, comme Ctrl T et Ctrl W.</p>
    <input aria-label="Chercher une commande" placeholder="Chercher une commande" value={q} onChange={(e) => setQ(e.target.value)} />
    <ul className="keyset">{list.map(([n, , d]) => <li key={n}><span className="grow">{n}</span>{d && <kbd className={keys[d] && keys[d] !== n ? 'off' : ''}>{d}</kbd>}<button type="button" className={`chip ${wait === n ? 'on' : ''}`} aria-label={`Raccourci de ${n}`} onClick={() => setWait(wait === n ? null : n)}>{wait === n ? 'Appuyez…' : of(n) ?? 'Ajouter'}</button>{of(n) && <Btn tip="Retirer ce raccourci" className="sm" onClick={() => del(n)}><Trash2 /></Btn>}</li>)}</ul>
  </Dialog>;
}
/** Une couleur impossible sous la teinte du biome : deux issues, montrées avant de choisir. */
function TintDialog({ color }: { color: string }) {
  const r = engine.res!, hex = engine.tintHex() ?? '#ffffff', t = hexToRgb(hex), got = rgbToHex(...(hexToRgb(color).map((v, i) => Math.round((Math.min(255, (v * 255) / t[i]) * t[i]) / 255)) as [number, number, number]));
  return <Dialog title="Cette couleur changerait en jeu">
    <p>Minecraft recolore une partie de « {r.name} » selon le biome. Votre couleur y serait différente de celle des autres faces.</p>
    <div className="tints"><div><i style={{ background: color }} />Votre couleur</div><div><i style={{ background: got }} />Ce que montrerait le jeu</div></div>
    <button type="button" className="choice pri" onClick={() => { closeDialog(); void modeler.bakeTint().then(() => toast('Couleurs exactes activées. Vous pouvez dessiner.', 'ok'), fail); }}><b>Garder ma couleur exacte</b><small>Le vert actuel est fixé dans la texture. Le bloc aura la même couleur dans tous les biomes.</small></button>
    <button type="button" className="choice" onClick={() => { const rec = engine.rec!; rec.keepTint = [...(rec.keepTint ?? []), r.key]; engine.touchRec(); closeDialog(); }}><b>Garder la teinte du biome</b><small>L’herbe varie selon les biomes. Les couleurs vives y seront approchées.</small></button>
  </Dialog>;
}
/** Une ancienne version à côté de l'actuelle, avant de la reprendre. */
function VersionDialog({ v }: { v: VersionRec }) {
  const old = useMemo(() => { const d = engine.versionDoc(v); return composite(d); }, [v]), now = engine.display(v.path);
  return <Dialog title={v.label} footer={<><button type="button" className="btn" onClick={() => { closeDialog(); void db.deleteVersion(v).then(() => bump('history')); }}>Supprimer</button><button type="button" className="btn pri" onClick={() => { closeDialog(); engine.restoreVersion(v).then(() => toast('Version restaurée. Vous pouvez annuler.', 'ok'), fail); }}>Restaurer</button></>}>
    <p>{v.path.split('/').pop()} · {new Date(v.at).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })} · {v.layers.length} calque{v.layers.length > 1 ? 's' : ''}</p>
    <figure className="cmp"><div><BufThumb b={old} size={180} /><figcaption>Cette version · {v.w}×{v.h}</figcaption></div><div><BufThumb b={now} size={180} /><figcaption>Maintenant{now && ` · ${now.w}×${now.h}`}</figcaption></div></figure></Dialog>;
}
export function Dialogs() {
  const d = useApp((s) => s.dialog), data = useApp((s) => s.dialogData);
  switch (d) {
    case 'new': return <NewProject />;
    case 'pwa': return <InstallDialog />;
    case 'vanilla': return <VanillaDialog />;
    case 'import': return <ImportDialog plan={data as ImportPlan} />;
    case 'export': return <ExportDialog keys={Array.isArray(data) ? (data as string[]) : null} />;
    case 'installed': return <Installed {...(data as Parameters<typeof Installed>[0])} />;
    case 'resize': return engine.doc ? <ResizeDialog /> : null;
    case 'tint': return engine.res ? <TintDialog color={data as string} /> : null;
    case 'texpick': return engine.me ? <TexPickDialog data={data as Parameters<typeof TexPickDialog>[0]['data']} /> : null;
    case 'newtex': return engine.me ? <NewTexDialog /> : null;
    case 'modeljson': return engine.me ? <ModelJsonDialog /> : null;
    case 'fx': return engine.doc ? <FxDialog start={(data as undefined) ?? undefined} /> : null;
    case 'compare': return engine.doc ? <CompareDialog /> : null;
    case 'quick': return engine.rec ? <QuickDialog commands={COMMANDS} /> : null;
    case 'apply': return <ApplyDialog keys={data as string[]} />;
    case 'version': return <VersionDialog v={data as VersionRec} />;
    case 'gestures': return <GesturesDialog />;
    case 'settings': return <SettingsDialog />;
    case 'help': return <Help />;
    case 'keys': return <KeysDialog />;
    case 'confirm': return <Confirm {...(data as Parameters<typeof Confirm>[0])} />;
    default: return null;
  }
}
