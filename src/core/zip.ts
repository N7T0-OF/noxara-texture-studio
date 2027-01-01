import { inflateSync, Zip, ZipDeflate, ZipPassThrough } from 'fflate';

export interface ZipEntry { path: string; size: number; csize: number; method: number; offset: number }
/** Chemin sûr : pas de remontée, pas de chemin absolu. Renvoie null s'il faut ignorer l'entrée. */
export function safePath(p: string): string | null {
  const s = p.replace(/\\/g, '/').replace(/^(\.\/)+/, '');
  if (!s || s.startsWith('/') || /^[a-zA-Z]:/.test(s) || s.split('/').some((k) => k === '..' || k === '.')) return null;
  return s;
}
/** Lecture paresseuse : seul le répertoire central est chargé, chaque fichier est extrait à la demande. */
export class ZipReader {
  private constructor(private blob: Blob, readonly entries: Map<string, ZipEntry>) {}
  static async open(blob: Blob): Promise<ZipReader> {
    const tail = new Uint8Array(await blob.slice(Math.max(0, blob.size - 65557)).arrayBuffer());
    const dv = new DataView(tail.buffer);
    let e = tail.length - 22;
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('Archive ZIP illisible ou incomplète.');
    const count = dv.getUint16(e + 10, true), size = dv.getUint32(e + 12, true), off = dv.getUint32(e + 16, true);
    if (count === 0xffff || off === 0xffffffff) throw new Error('Les archives ZIP64 (plus de 4 Go ou 65 535 fichiers) ne sont pas prises en charge.');
    const cd = new Uint8Array(await blob.slice(off, off + size).arrayBuffer()), v = new DataView(cd.buffer);
    const entries = new Map<string, ZipEntry>();
    const dec = new TextDecoder();
    for (let p = 0; p + 46 <= cd.length && v.getUint32(p, true) === 0x02014b50;) {
      const n = v.getUint16(p + 28, true), flags = v.getUint16(p + 8, true);
      const path = safePath(dec.decode(cd.subarray(p + 46, p + 46 + n)));
      if (flags & 1) throw new Error('Cette archive est protégée par un mot de passe.');
      if (path && !path.endsWith('/')) entries.set(path, { path, method: v.getUint16(p + 10, true), csize: v.getUint32(p + 20, true), size: v.getUint32(p + 24, true), offset: v.getUint32(p + 42, true) });
      p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    return new ZipReader(blob, entries);
  }
  async read(path: string): Promise<Uint8Array | null> {
    const e = this.entries.get(path);
    if (!e) return null;
    const head = new DataView(await this.blob.slice(e.offset, e.offset + 30).arrayBuffer());
    const start = e.offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
    const raw = new Uint8Array(await this.blob.slice(start, start + e.csize).arrayBuffer());
    if (e.method === 0) return raw;
    if (e.method === 8) return inflateSync(raw, { out: new Uint8Array(e.size) });
    throw new Error(`Compression non prise en charge dans ${path}.`);
  }
}
/** Écriture en flux : chaque fichier est libéré dès qu'il est ajouté. */
export class ZipWriter {
  private parts: Uint8Array[] = [];
  private err: Error | null = null;
  private z = new Zip((err, chunk) => { if (err) this.err = err; else this.parts.push(chunk); });
  readonly paths = new Set<string>();
  add(path: string, data: Uint8Array) {
    if (this.paths.has(path)) return;
    this.paths.add(path);
    const packed = /\.(png|ogg|jpg|zip)$/i.test(path);
    const f = packed ? new ZipPassThrough(path) : new ZipDeflate(path, { level: 6 });
    this.z.add(f);
    f.push(data, true);
    if (this.err) throw this.err;
  }
  end(): Blob {
    this.z.end();
    if (this.err) throw this.err;
    return new Blob(this.parts as BlobPart[], { type: 'application/zip' });
  }
}
export const utf8 = (s: string) => new TextEncoder().encode(s);
export const text = (b: Uint8Array) => new TextDecoder().decode(b).replace(/^\uFEFF/, '');
