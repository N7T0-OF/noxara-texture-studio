import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { closeDialog } from '../state/store';
import type { Buf } from '../core/pixels';
import type { Resource } from '../core/library';
import { drawFlat, drawThumb } from './thumbs';

export function Btn({ tip, on, className = '', children, ...p }: { tip: string; on?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" title={tip} aria-label={tip} aria-pressed={on} className={`ib ${on ? 'on' : ''} ${className}`} {...p}>{children}</button>;
}
export function Slider({ label, value, min = 0, max = 1, step = 0.01, fmt, onChange, onCommit }: { label: string; value: number; min?: number; max?: number; step?: number; fmt?: (v: number) => string; onChange: (v: number) => void; onCommit?: () => void }) {
  const id = useId();
  return <div className="field slider"><label htmlFor={id}>{label}</label><input id={id} type="range" min={min} max={max} step={step} value={value} style={{ '--p': `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties} onChange={(e) => onChange(+e.target.value)} onPointerUp={onCommit} onKeyUp={onCommit} /><output>{fmt ? fmt(value) : Math.round(value * 100) + ' %'}</output></div>;
}
export function Toggle({ label, on, onChange, hint }: { label: string; on: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return <label className="field toggle"><span>{label}{hint && <small>{hint}</small>}</span><input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} /></label>;
}
export function Select<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Record<T, string> | [T, string][]; onChange: (v: T) => void }) {
  const list = Array.isArray(options) ? options : (Object.entries(options) as [T, string][]);
  return <label className="field"><span>{label}</span><select value={value} onChange={(e) => onChange(e.target.value as T)}>{list.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>;
}
export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, ReactNode, string?][]; onChange: (v: T) => void; label: string }) {
  return <div className="seg" role="group" aria-label={label}>{options.map(([k, v, tip]) => <button key={k} type="button" title={tip} aria-label={tip} aria-pressed={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{v}</button>)}</div>;
}
export function Dialog({ title, children, footer, wide, onClose = closeDialog }: { title: string; children: ReactNode; footer?: ReactNode; wide?: boolean; onClose?: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return <dialog ref={ref} className={wide ? 'wide' : ''} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onPointerDown={(e) => { if (e.target === ref.current) onClose(); }}>
    <div className="dlg"><header><h2>{title}</h2><Btn tip="Fermer" onClick={onClose}><X /></Btn></header><div className="body">{children}</div>{footer && <footer>{footer}</footer>}</div>
  </dialog>;
}
export function ResThumb({ r, size = 40, k }: { r: Resource; size?: number; k?: unknown }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { let live = true; const c = ref.current!; const t = setTimeout(() => { if (live) void drawThumb(c, r); }, 30); return () => { live = false; clearTimeout(t); }; }, [r, k]);
  return <canvas ref={ref} width={size * 2} height={size * 2} style={{ width: size, height: size }} className="thumb" aria-hidden />;
}
export function BufThumb({ b, size = 40, k, path }: { b: Buf | null | undefined; size?: number; k?: unknown; path?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (b) drawFlat(ref.current!, b, path); }, [b, k, path]);
  return <canvas ref={ref} width={size * 2} height={size * 2} style={{ width: size, height: size }} className="thumb check" aria-hidden />;
}
/** Nom modifiable par double-clic ou par le menu. */
export function Rename({ value, onDone, editing, setEditing }: { value: string; onDone: (v: string) => void; editing: boolean; setEditing: (v: boolean) => void }) {
  const [t, set] = useState(value);
  useEffect(() => set(value), [value, editing]);
  if (!editing) return <span className="name" onDoubleClick={() => setEditing(true)}>{value}</span>;
  const end = (ok: boolean) => { setEditing(false); if (ok && t.trim() && t !== value) onDone(t.trim()); };
  return <input className="name" aria-label="Nom" autoFocus value={t} onChange={(e) => set(e.target.value)} onFocus={(e) => e.target.select()} onBlur={() => end(true)} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); }} />;
}
export const Logo = ({ size = 28 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden><path fill="#ffb454" d="M8 1h2v1h2v1h2v1h-2v1h-2v1H8v1H6V6H4V5H2V4h2V3h2V2h2z" /><path fill="#c9692c" d="M2 5h2v1h2v1h2v8H6v-1H4v-1H2z" /><path fill="#6f3a24" d="M14 5v8h-2v1h-2v1H8V7h2V6h2V5z" /><path fill="#ffe2b0" d="M7 3h2v1H7zM3 7h1v2H3zM5 10h1v2H5z" /><path fill="#1d1f22" d="M10 9h1v1h-1zM12 8h1v1h-1zM11 10h1v1h-1zM12 9v1h-1V9z" /></svg>;
