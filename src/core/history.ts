export interface HistoryEntry { id: number; label: string; paths: string[]; bytes: number; time: number; /** ressource concernée, rouverte si l'étape est annulée depuis une autre */ res?: string; undo(): void; redo(): void }
/** Historique linéaire borné en mémoire : les plus anciennes étapes sortent les premières. */
export class History {
  entries: HistoryEntry[] = [];
  /** Nombre d'étapes appliquées. */
  pos = 0;
  private n = 1;
  constructor(private maxBytes = 256 << 20, private maxCount = 400) {}
  push(e: Omit<HistoryEntry, 'id' | 'time'>) {
    this.entries.length = this.pos;
    this.entries.push({ ...e, id: this.n++, time: Date.now() });
    let bytes = this.entries.reduce((s, x) => s + x.bytes, 0);
    while (this.entries.length > 1 && (bytes > this.maxBytes || this.entries.length > this.maxCount)) bytes -= this.entries.shift()!.bytes;
    this.pos = this.entries.length;
  }
  /** Réunit en une seule étape tout ce que `fn` enregistre. */
  group(label: string, fn: () => void) {
    const from = this.pos;
    this.entries.length = from;
    fn();
    this.merge(label, from);
  }
  /** Réunit les étapes enregistrées depuis la position `from`. */
  merge(label: string, from: number) {
    const l = this.entries.slice(from);
    if (l.length < 2) { if (l[0]) l[0].label = label; return; }
    this.entries.length = this.pos = from;
    this.push({ label, paths: [...new Set(l.flatMap((e) => e.paths))], res: l.find((e) => e.res)?.res, bytes: l.reduce((s, e) => s + e.bytes, 0), undo: () => { for (const e of [...l].reverse()) e.undo(); }, redo: () => { for (const e of l) e.redo(); } });
  }
  undo() { if (!this.pos) return null; const e = this.entries[--this.pos]; e.undo(); return e; }
  redo() { const e = this.entries[this.pos]; if (!e) return null; this.pos++; e.redo(); return e; }
  clear() { this.entries = []; this.pos = 0; }
  uses(path: string) { return this.entries.some((e) => e.paths.includes(path)); }
}
