import { useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { frameSize } from '../core/animation';
import { checkSize, INTERPOLATIONS, resizeBuf, RESOLUTIONS, type Interp } from '../core/ops';
import { decodePNG, isPng } from '../core/png';
import { hexToRgb, rgbToHex, type Buf } from '../core/pixels';
import { modeler } from '../state/modeler';
import type { McVersion, VanillaIndex } from '../core/vanilla';
import { db } from '../state/db';
import { engine } from '../state/engine';
import { archiveVersion, createProject, decodeImage, exportPack, exportProject, installArchive, installFolder, installVersion, listVersions, pickFiles, planExport, renderIcon, runImport, setProjectVersion, type Decision, type ExportMode, type ImportPlan } from '../state/io';
import { closeDialog, openDialog, setApp, toast, useApp } from '../state/store';
import { encodePNG } from '../core/png';
import { Btn, BufThumb, Dialog, Select, Seg, Toggle } from './bits';
import { drawFlat } from './thumbs';
import { GesturesDialog } from './Actions';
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
  const [v, setV] = useState(engine.rec?.version ?? '');
  return <Dialog title="Version de Minecraft" footer={<button type="button" className="btn pri" disabled={!v} onClick={async () => { try { const i = await installVersion(v); closeDialog(); await setProjectVersion(i); toast(`Projet passé en ${i.label}.`, 'ok'); } catch (e) { fail(e); } }}>Utiliser cette version</button>}>
    <p>Vos calques sont conservés. Seules les textures d’origine et le format du pack exporté changent.</p><VersionPicker value={v} onChange={setV} /></Dialog>;
}
function ImportDialog({ plan: first }: { plan: ImportPlan }) {
  const [plan, setPlan] = useState(first), [cmp, setCmp] = useState<{ path: string; a: Buf | null; b: Buf | null } | null>(null), [n, setN] = useState(60);
  const conf = plan.items.filter((i) => i.conflict), fresh = plan.items.length - conf.length;
  const set = (d: Decision, path?: string) => setPlan({ ...plan, items: plan.items.map((i) => (i.conflict && (!path || i.path === path) ? { ...i, decision: d === 'layer' && !i.path.endsWith('.png') ? 'replace' : d } : i)) });
  const tree = plan.items.reduce<Record<string, number>>((m, i) => { const k = i.path.replace(/^assets\/([^/]+)\/([^/]+)(\/[^/]+)?\/.*$/, '$1 / $2$3').replace(/^([^/]+)$/, 'racine'); m[k] = (m[k] ?? 0) + 1; return m; }, {});
  const count = plan.items.filter((i) => i.decision !== 'skip').length;
  return <Dialog title={`Importer ${plan.title}`} wide footer={<><button type="button" className="btn" onClick={closeDialog}>Annuler</button><button type="button" className="btn pri" disabled={!count} onClick={async () => { closeDialog(); try { toast(`${await runImport(plan)} fichier(s) importé(s).`, 'ok'); } catch (e) { fail(e); } }}>Importer {count} fichier{count > 1 ? 's' : ''}</button></>}>
    {plan.meta && <p>« {plan.meta.description || 'Sans description'} » · format {plan.meta.min === plan.meta.max ? plan.meta.min : `${plan.meta.min} à ${plan.meta.max}`}{engine.rec && (plan.meta.min > engine.rec.format.major || plan.meta.max < engine.rec.format.major) && <span className="issue warn"> Ce pack ne vise pas {engine.rec.version} (format {engine.rec.format.major}).</span>}</p>}
    {plan.loose && <p className="note">Images isolées : chacune est associée à la texture Vanilla du même nom, sinon rangée dans textures/block.</p>}
    <div className="tree-sum">{Object.entries(tree).sort().map(([k, v]) => <span key={k}>{k} <b>{v}</b></span>)}</div>
    <p>{fresh} nouveau{fresh > 1 ? 'x' : ''} fichier{fresh > 1 ? 's' : ''}{plan.ignored.length > 0 && `, ${plan.ignored.length} ignoré(s)`}.</p>
    {conf.length > 0 && <section><h3>{conf.length} fichier{conf.length > 1 ? 's' : ''} déjà présent{conf.length > 1 ? 's' : ''}</h3><div className="row wrap"><span>Pour tous :</span><button type="button" className="chip" onClick={() => set('replace')}>Remplacer</button><button type="button" className="chip" onClick={() => set('skip')}>Ignorer</button><button type="button" className="chip" onClick={() => set('duplicate')}>Dupliquer</button><button type="button" className="chip" onClick={() => set('layer')}>Ajouter en calque</button></div>
      <ul className="conf">{conf.slice(0, n).map((i) => <li key={i.path}><code>{i.path.replace('assets/minecraft/', '')}</code>{i.edited && <em>retouchée</em>}<select aria-label={`Action pour ${i.path}`} value={i.decision} onChange={(e) => set(e.target.value as Decision, i.path)}><option value="replace">Remplacer{i.edited ? ' (calques perdus)' : ''}</option><option value="skip">Ignorer</option><option value="duplicate">Dupliquer</option>{i.path.endsWith('.png') && <option value="layer">Ajouter en calque</option>}</select>
        {i.path.endsWith('.png') && <button type="button" className="link" onClick={async () => { const d = await i.read(); setCmp({ path: i.path, a: await engine.preview(i.path), b: isPng(d) ? decodePNG(d) : null }); }}>Comparer</button>}</li>)}</ul>{conf.length > n && <button type="button" className="link" onClick={() => setN(n + 200)}>Afficher plus</button>}
      {cmp && <figure className="cmp"><div><BufThumb b={cmp.a} size={160} /><figcaption>Dans le projet · {cmp.a?.w}×{cmp.a?.h}</figcaption></div><div><BufThumb b={cmp.b} size={160} /><figcaption>À importer · {cmp.b?.w}×{cmp.b?.h}</figcaption></div></figure>}</section>}
  </Dialog>;
}
function ExportDialog() {
  const [mode, setMode] = useState<ExportMode>([...engine.files.values()].some((f) => !f.own) ? 'full' : 'changes'), [desc, setDesc] = useState(engine.rec!.description), [icon, setIcon] = useState<Buf | null>(null);
  const p = planExport(mode), errs = p.issues.filter((i) => i.level === 'error').length;
  const setIc = (b: Uint8Array) => { engine.rec!.icon = b; engine.touchRec(); setIcon(decodePNG(b)); };
  useEffect(() => { void (async () => setIcon(decodePNG(engine.rec!.icon ?? (await renderIcon()))))(); }, []);
  return <Dialog title="Exporter" wide footer={<><button type="button" className="btn" onClick={() => { closeDialog(); void engine.flush().then(() => exportProject(engine.rec!.id)).catch(fail); }}>Projet modifiable (.nxts)</button><button type="button" className="btn pri" data-testid="export-zip" onClick={() => { engine.rec!.description = desc; engine.touchRec(); closeDialog(); exportPack(mode).then(() => toast('Pack créé. Placez le .zip dans le dossier resourcepacks de Minecraft.', 'ok'), fail); }}>{errs ? 'Exporter malgré tout' : 'Exporter le pack .zip'}</button></>}>
    <div className="exp"><div className="icon"><BufThumb b={icon} size={96} /><button type="button" className="link" onClick={async () => { const [f] = await pickFiles({ accept: 'image/*', multiple: false }); if (f) try { const i = await decodeImage(f.file); setIc(encodePNG(i.w === i.h && i.w <= 512 ? i : resizeBuf(i, 128, 128, 'area'))); } catch (e) { fail(e); } }}>Choisir une image</button><button type="button" className="link" onClick={async () => setIc(await renderIcon())}>Rendu de « {engine.res?.name} »</button></div>
      <div className="grow"><label className="field"><span>Description en jeu</span><input value={desc} maxLength={200} placeholder={engine.rec!.name} onChange={(e) => setDesc(e.target.value)} /></label>
        <Seg label="Contenu" value={mode} onChange={setMode} options={[['changes', 'Modifications seules'], ['full', 'Pack complet']]} />
        <p className="note">{mode === 'full' ? 'Tout le pack importé, avec vos retouches par-dessus. Les fichiers non modifiés sont recopiés à l’identique.' : 'Uniquement vos textures et modèles modifiés. Minecraft complète avec ses propres ressources.'} Les textures Vanilla intactes ne sont jamais incluses.</p>
        <p>{p.edited} modifié{p.edited > 1 ? 's' : ''}{mode === 'full' && `, ${p.imported} repris du pack importé`} · Minecraft {engine.rec!.version}, format {engine.rec!.format.major}</p></div></div>
    <section><h3>Vérifications</h3>{p.issues.length ? <ul className="issues">{p.issues.slice(0, 80).map((i, k) => <li key={k} className={`issue ${i.level}`}>{i.path && <code>{i.path.replace('assets/minecraft/', '')}</code>} {i.text}</li>)}{p.issues.length > 80 && <li>et {p.issues.length - 80} autres…</li>}</ul> : <p className="issue ok">Chemins, dimensions, modèles et métadonnées : aucun problème détecté.</p>}</section>
  </Dialog>;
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
function SettingsDialog() {
  const s = useApp(), [van, setVan] = useState<VanillaIndex[]>([]), [use, setUse] = useState<StorageEstimate>({}), [kept, setKept] = useState<boolean | null>(null);
  const load = () => { void db.vanillaList().then(setVan); void navigator.storage?.estimate?.().then(setUse); void navigator.storage?.persisted?.().then(setKept); };
  useEffect(load, []);
  return <Dialog title="Paramètres">
    <section><h3>Interface</h3><p className="note">Les réglages de dessin et d’affichage sont dans Actions, onglet Préf.</p><div className="row wrap"><button type="button" className="btn" onClick={() => openDialog('gestures')}>Commandes gestuelles</button><button type="button" className="btn" disabled={!Object.keys(s.pos).length} onClick={() => setApp({ pos: {}, panelWidth: 300 })}>Remettre les panneaux à leur place</button></div></section>
    <section><h3>Stockage local</h3><p>{use.usage != null ? `${(use.usage / 1e6).toFixed(0)} Mo utilisés${use.quota ? ` sur ${(use.quota / 1e9).toFixed(0)} Go autorisés` : ''}.` : ''} {kept === false && <button type="button" className="link" onClick={async () => setKept((await navigator.storage.persist?.()) ?? null)}>Demander un stockage permanent</button>}{kept && 'Le navigateur ne l’effacera pas de lui-même.'}</p>
      <ul className="conf">{van.map((v) => <li key={v.id}><span>Minecraft {v.label}</span><small>{Object.keys(v.textures).length} textures · {(v.size / 1e6).toFixed(1)} Mo</small><Btn tip={`Supprimer les ressources ${v.label}`} className="sm" disabled={engine.rec?.version === v.id} onClick={async () => { await db.deleteVanilla(v.id); load(); }}><Trash2 /></Btn></li>)}</ul></section>
    <p className="note">Noxara Texture Studio {__APP_VERSION__}. Vos projets ne quittent jamais cet appareil. Logiciel non officiel, sans lien avec Mojang ni Microsoft.</p>
  </Dialog>;
}
const KEYS: [string, string][] = [['B / S / E', 'Pinceau / estompe / gomme'], ['M, L, W', 'Sélection : rectangle, lasso, baguette'], ['I ou Alt', 'Pipette'], ['G / D', 'Pot de peinture / dégradé'], ['V / T', 'Déplacer / transformer'], ['H ou Espace', 'Déplacer la vue'], ['[ et ]', 'Taille du pinceau'], ['0 à 9', 'Opacité'], ['X', 'Échanger les couleurs'], ['1, 2, 3 avec Alt', 'Vue 2D, 3D, côte à côte'], ['C', 'Comparer avec l’original (maintenir)'], ['Ctrl Z / Ctrl Maj Z', 'Annuler / rétablir'], ['Ctrl C, X, V, A, D', 'Copier, couper, coller, tout sélectionner, désélectionner'], ['Ctrl Maj I', 'Inverser la sélection'], ['Suppr', 'Effacer la sélection'], ['Entrée / Échap', 'Appliquer / annuler la transformation'], ['Maj clic', 'Ligne droite depuis le dernier point'], ['Tab', 'Masquer l’interface'], ['Ctrl E / Ctrl S', 'Exporter / sauvegarder'], ['F', 'Recentrer la vue']];
const Help = () => <Dialog title="Raccourcis et gestes"><dl className="keys">{KEYS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl><h3>Au doigt</h3><dl className="keys"><div><dt>Deux doigts</dt><dd>Zoomer, déplacer et pivoter le canevas ; tourner le modèle en 3D</dd></div><div><dt>Toucher à deux doigts</dt><dd>Annuler ; maintenir pour annuler en série</dd></div><div><dt>Toucher à trois doigts</dt><dd>Rétablir</dd></div><div><dt>Doigt maintenu</dt><dd>Pipette</dd></div><div><dt>Trois doigts vers le bas</dt><dd>Copier, couper, coller</dd></div><div><dt>Trois doigts frottés</dt><dd>Effacer le calque</dd></div><div><dt>Toucher à quatre doigts</dt><dd>Plein écran</dd></div><div><dt>Pincement rapide</dt><dd>Ajuster à l’écran</dd></div><div><dt>En 3D, hors du bloc</dt><dd>Un doigt tourne la caméra</dd></div></dl></Dialog>;
function Confirm({ title, text, ok, run }: { title: string; text: string; ok: string; run: () => void }) { return <Dialog title={title} footer={<><button type="button" className="btn" onClick={closeDialog}>Annuler</button><button type="button" className="btn pri" autoFocus onClick={() => { closeDialog(); run(); }}>{ok}</button></>}><p>{text}</p></Dialog>; }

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
export function Dialogs() {
  const d = useApp((s) => s.dialog), data = useApp((s) => s.dialogData);
  switch (d) {
    case 'new': return <NewProject />;
    case 'vanilla': return <VanillaDialog />;
    case 'import': return <ImportDialog plan={data as ImportPlan} />;
    case 'export': return <ExportDialog />;
    case 'resize': return engine.doc ? <ResizeDialog /> : null;
    case 'tint': return engine.res ? <TintDialog color={data as string} /> : null;
    case 'texpick': return engine.me ? <TexPickDialog data={data as Parameters<typeof TexPickDialog>[0]['data']} /> : null;
    case 'newtex': return engine.me ? <NewTexDialog /> : null;
    case 'modeljson': return engine.me ? <ModelJsonDialog /> : null;
    case 'gestures': return <GesturesDialog />;
    case 'settings': return <SettingsDialog />;
    case 'help': return <Help />;
    case 'confirm': return <Confirm {...(data as Parameters<typeof Confirm>[0])} />;
    default: return null;
  }
}
