import { ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { inputs, onInputState, startMic, startMidi } from '../input/hub'; import { unlock } from '../audio/engine';
const P: Record<string, ReactNode> = {
  hoy: <><rect x="4" y="5" width="16" height="15" rx="1.5" /><path d="M4 9.5h16M8 3v4M16 3v4" /></>, curso: <><path d="M12 6.5C10 5 7 4.500 4 5v13c3-.5 6 0 8 1.500 2-1.500 5-2 8-1.500V5c-3-.5-6 0-8 1.500zM12 6.500v13" /></>,
  canciones: <><path d="M9 18V5.500l10-2V16" /><circle cx="6.500" cy="18" r="2.500" /><circle cx="16.500" cy="16" r="2.500" /></>, entrenar: <><path d="M5 20 9 4h6l4 16zM7 14h10M12 14l5-8" /></>, progreso: <><path d="M5 4v16M9 4v16M13 4v16M16 4.500l4 15" /></>, ajustes: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
  play: <path d="M7 4.500v15l12-7.500z" fill="currentColor" />, pausa: <path d="M8 5v14M16 5v14" strokeWidth="3" />, atras: <path d="M15 5l-7 7 7 7" />, cerrar: <path d="M6 6l12 12M18 6L6 18" />, micro: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3" /></>, repetir: <><path d="M5 12a7 7 0 1 1 2 5" /><path d="M4 18.500 7 17l1.500 3" /></>, mas: <path d="M12 5v14M5 12h14" />, menos: <path d="M5 12h14" />, ok: <path d="M5 12.500l5 5L19 7" />, buscar: <><circle cx="10.500" cy="10.500" r="6" /><path d="M15 15l5 5" /></>, importar: <><path d="M12 4v11M7.500 11l4.500 4.500L16.500 11M5 20h14" /></>, sonido: <><path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11" /></>, opciones: <><path d="M4 7h16M4 12h16M4 17h16" /></>, grabar: <circle cx="12" cy="12" r="6" fill="currentColor" />, papelera: <path d="M5 7h14M9 7V4.500h6V7M7 7l1 13h8l1-13" />,
};
export const Icon = ({ n }: { n: string }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{P[n]}</svg>;
export function Seg<T extends string | number>({ v, set, o, label }: { v: T; set: (v: T) => void; o: [T, string][]; label: string }) { return <div className="seg" role="group" aria-label={label}>{o.map(([k, t]) => <button key={k} type="button" aria-pressed={k === v} onClick={() => set(k)}>{t}</button>)}</div>; }
export function Dialog({ title, open, close, children }: { title: string; open: boolean; close: () => void; children: ReactNode }) {
  const r = useRef<HTMLDialogElement>(null); useEffect(() => { const d = r.current!; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open]);
  return <dialog ref={r} onClose={close} onClick={e => { if (e.target === r.current) close(); }} aria-label={title}>{open && <><div className="cabd"><h3>{title}</h3><button className="b ic plano" aria-label="Cerrar" onClick={close}><Icon n="cerrar" /></button></div><div className="cuerpo">{children}</div></>}</dialog>;
}
let snap = 0; if (typeof window !== 'undefined') onInputState(() => { snap++; });
export const useInputs = () => { useSyncExternalStore(onInputState, () => snap); return inputs; };
export function MicChip({ compact }: { compact?: boolean }) {
  const i = useInputs(), lv = Math.max(0, Math.min(1, (i.level + 70) / 55));
  if (i.midi.length && i.mic !== 'on') return <span className="micro peq">MIDI: {i.midi[0]}</span>;
  if (i.mic === 'on') return <span className="micro peq" title="La app está escuchando"><Icon n="micro" /><span className="vu"><i style={{ transform: `scaleX(${lv})` }} /></span></span>;
  return <button className="b" onClick={() => { unlock(); startMic(); startMidi(); }} disabled={i.mic === 'asking'}><Icon n="micro" />{compact ? 'Micrófono' : i.mic === 'asking' ? 'Pidiendo permiso…' : 'Activar micrófono'}</button>;
}
export function MicError() { const i = useInputs(); return i.micError ? <p className="aviso mal" role="alert">{i.micError}</p> : null; }
export const Level = ({ n }: { n: number }) => <span className="nivel" role="img" aria-label={`Nivel ${Math.round(n)} de 10`}>{Array.from({ length: 10 }, (_, i) => <i key={i} className={i < Math.round(n) ? 'si' : ''} />)}</span>;
export function Cover({ title, by, foot, href, mini }: { title: string; by?: string; foot?: ReactNode; href?: string; mini?: boolean }) { const c = 'tapa' + (mini ? ' mini' : ''), k = <><span className="autor">{by || '\u00a0'}</span><span className="tit">{title}</span><span className="pie">{foot ?? '\u00a0'}</span></>; return href ? <a className={c} href={href}>{k}</a> : <div className={c}>{k}</div>; }
export const Back = ({ to, children }: { to: string; children: ReactNode }) => <a className="b plano volver" href={to}><Icon n="atras" />{children}</a>;
export function useRoute() { const [h, s] = useState(location.hash || '#/hoy'); useEffect(() => { const f = () => s(location.hash || '#/hoy'); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []); return h.replace(/^#\//, '').split('/').map(decodeURIComponent); }
export const go = (h: string) => { location.hash = h; };
export function useWake(on: boolean) { useEffect(() => { if (!on || !('wakeLock' in navigator)) return; let l: any, dead = false; const f = async () => { if (document.hidden || dead) return; try { l = await (navigator as any).wakeLock.request('screen'); } catch { /* sin permiso */ } }; f(); document.addEventListener('visibilitychange', f); return () => { dead = true; document.removeEventListener('visibilitychange', f); l?.release?.().catch(() => {}); }; }, [on]); }
export const fmtDate = (t: number) => new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' });
export const pct = (x: number) => `${Math.round(x * 100)} %`;
export function useAsync<T>(f: () => Promise<T>, deps: unknown[]): { data?: T; error?: string } { const [s, set] = useState<{ data?: T; error?: string }>({}); useEffect(() => { let on = true; set({}); f().then(d => on && set({ data: d }), e => on && set({ error: e?.message ?? String(e) })); return () => { on = false; }; }, deps); return s; }
