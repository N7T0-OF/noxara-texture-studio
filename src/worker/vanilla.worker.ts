import { indexArchive, indexFiles } from '../core/vanilla';

/** Téléchargement et indexation hors du fil principal : l'interface reste fluide. */
export type Job = { kind: 'download'; id: string; url: string } | { kind: 'archive'; id: string; blob: Blob } | { kind: 'folder'; id: string; files: { path: string; file: Blob }[] };
const post = (m: unknown, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);

self.onmessage = async (e: MessageEvent<Job>) => {
  const j = e.data;
  try {
    let out;
    if (j.kind === 'folder') {
      const files: Record<string, Uint8Array> = {};
      for (const f of j.files) files[f.path] = new Uint8Array(await f.file.arrayBuffer());
      out = indexFiles(files, j.id);
    } else {
      let data: Uint8Array;
      if (j.kind === 'archive') data = new Uint8Array(await j.blob.arrayBuffer());
      else {
        const meta = await fetch(j.url);
        if (!meta.ok) throw new Error(`Serveur Mojang : erreur ${meta.status}.`);
        const { client } = (await meta.json()).downloads;
        const r = await fetch(client.url);
        if (!r.ok || !r.body) throw new Error(`Téléchargement refusé (${r.status}).`);
        data = new Uint8Array(client.size);
        const rd = r.body.getReader();
        for (let o = 0, last = 0; ;) {
          const { done, value } = await rd.read();
          if (done) { if (o !== client.size) throw new Error('Téléchargement interrompu.'); break; }
          if (o + value.length > data.length) throw new Error('Taille de fichier inattendue.');
          data.set(value, o);
          o += value.length;
          if (o - last > 400000) { last = o; post({ progress: o / client.size, text: `Téléchargement depuis Mojang… ${(o / 1e6).toFixed(0)} / ${(client.size / 1e6).toFixed(0)} Mo` }); }
        }
        const sum = [...new Uint8Array(await crypto.subtle.digest('SHA-1', data as BufferSource))].map((b) => b.toString(16).padStart(2, '0')).join('');
        if (client.sha1 && sum !== client.sha1) throw new Error('Le fichier reçu est corrompu (empreinte SHA-1 différente).');
      }
      post({ text: 'Extraction des textures…' });
      out = indexArchive(data, j.id);
    }
    post({ done: true, index: out.index, bin: out.bin }, [out.bin.buffer]);
  } catch (err) {
    const m = (err as Error).message;
    post({ error: /fetch|network|load failed/i.test(m) ? 'Connexion aux serveurs de Mojang impossible. Vérifiez votre réseau, ou importez un fichier .jar.' : m });
  }
};
