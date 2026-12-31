import { useSyncExternalStore } from 'react'; import type { Block } from './core/coach/session';
import type { ToneProfile } from './core/dsp/detector'; import type { Tolerance } from './core/dsp/judge'; import { RULES, Rules } from './core/matcher/practice'; import type { SongProgress } from './core/coach/song'; import type { Skills } from './core/coach/skills'; import type { Score } from './core/score/model';

export interface Settings {
  naming: 'es' | 'en'; tolerance: Tolerance; sensitivity: 'baja' | 'normal' | 'alta'; metronome: 'visual' | 'sonido' | 'no'; countIn: number; volume: number; theme: 'auto' | 'claro' | 'oscuro'; colors: 'normal' | 'contraste';
  names: boolean; fingers: 'siempre' | 'fallo' | 'nunca'; scoreSize: number; view: 'auto' | 'A' | 'B' | 'C' | 'D'; keys: 61 | 76 | 88; wake: boolean; headphones: boolean; rules: Rules; goalDays: number; minutes: number; fragSize: number; mirror: boolean;
}
export interface Calib { profiles: ToneProfile[]; a4: number; noiseDb: number; latency: number; date: number; device: string }
export interface LogEntry { at: number; min: number; kind: 'cancion' | 'curso' | 'entrenar' | 'libre'; what: string }
export interface Imported { id: string; score: Score; date: number; origin: string }
export interface Recording { id: string; date: number; title: string; kind: 'audio' | 'video'; blob: Blob; secs: number; ref?: string; note?: string }
export interface LessonState { done?: number; parts: number[]; box?: number; due?: number }
export interface Day { date: number; minutes: number; blocks: Block[]; done: string[]; active?: string; spent: Record<string, number> }
export interface State {
  v: 1; created: number; updated: number; settings: Settings; calib: Calib | null; skills: Skills; songs: Record<string, SongProgress>; lessons: Record<string, LessonState>; log: LogEntry[]; recent: { at: number; bias: number; timing: number; accuracy: number; hands: string }[];
  best: Record<string, number>; training: Record<string, { box: number; due: number; ok: number; bad: number }>; current: string | null; day: Day | null; welcomed: boolean; backupAt: number; videos: { id: string; title: string; marks: { t: number; name: string }[] }[]; imported: { id: string; title: string; composer?: string; level: number; date: number }[]; bodyChecks: { at: number; answers: string[] }[];
}
export const defaults = (): State => ({
  v: 1, created: Date.now(), updated: 0, calib: null, skills: {}, songs: {}, lessons: {}, log: [], recent: [], best: {}, training: {}, current: null, day: null, welcomed: false, backupAt: 0, videos: [], imported: [], bodyChecks: [],
  settings: { naming: 'es', tolerance: 'normal', sensitivity: 'normal', metronome: 'visual', countIn: 4, volume: 0.8, theme: 'auto', colors: 'normal', names: true, fingers: 'fallo', scoreSize: 1, view: 'auto', keys: 61, wake: true, headphones: false, rules: { ...RULES }, goalDays: 4, minutes: 25, fragSize: 4, mirror: false },
});
let dbp: Promise<IDBDatabase> | null = null;
const db = () => (dbp ??= new Promise((ok, no) => { const r = indexedDB.open('atril', 1); r.onupgradeneeded = () => { for (const s of ['kv', 'scores', 'recs']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); }; r.onsuccess = () => ok(r.result); r.onerror = () => { dbp = null; no(r.error); }; }));
const run = async <T,>(st: string, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => { const d = await db(); return new Promise((ok, no) => { const tx = d.transaction(st, mode), r = f(tx.objectStore(st)); if (mode === 'readonly') r.onsuccess = () => ok(r.result); else tx.oncomplete = () => ok(r.result); tx.onerror = () => no(tx.error); tx.onabort = () => no(tx.error); }); };
export const idb = { get: <T,>(s: string, k: string) => run<T | undefined>(s, 'readonly', o => o.get(k)), put: (s: string, k: string, v: unknown) => run(s, 'readwrite', o => o.put(v, k)), del: (s: string, k: string) => run(s, 'readwrite', o => o.delete(k)), all: <T,>(s: string) => run<T[]>(s, 'readonly', o => o.getAll()) };

let state = defaults(), timer = 0; const subs = new Set<() => void>();
export let saveError = '';
const flush = async () => { clearTimeout(timer); timer = 0; try { await idb.put('kv', 'state', state); saveError = ''; } catch { saveError = 'No se ha podido guardar el progreso en este dispositivo. Exporta una copia desde Ajustes.'; subs.forEach(f => f()); } };
const merge = (s: Partial<State>): State => { const d = defaults(); return { ...d, ...s, settings: { ...d.settings, ...s.settings, rules: { ...d.settings.rules, ...s.settings?.rules } } }; };
export const store = {
  get: () => state,
  set(f: (s: State) => void) { const n = { ...state }; f(n); n.updated = Date.now(); state = n; subs.forEach(x => x()); if (!timer) timer = window.setTimeout(flush, 400); },
  setting<K extends keyof Settings>(k: K, v: Settings[K]) { store.set(s => { s.settings = { ...s.settings, [k]: v }; }); },
  async load() { try { const s = await idb.get<State>('kv', 'state'); if (s) state = merge(s); } catch { saveError = 'Este navegador no deja guardar datos (¿navegación privada?). El progreso se perderá al cerrar.'; } subs.forEach(f => f()); try { navigator.storage?.persist?.(); } catch { /* opcional */ } },
  async reset() { for (const s of ['kv', 'scores', 'recs']) await run(s, 'readwrite', o => o.clear()); state = defaults(); await flush(); subs.forEach(f => f()); },
  sub(f: () => void) { subs.add(f); return () => { subs.delete(f); }; }, flush,
};
if (typeof window !== 'undefined') { window.addEventListener('pagehide', () => { if (timer) flush(); }); document.addEventListener('visibilitychange', () => { if (document.hidden && timer) flush(); }); }
export function useStore<T>(sel: (s: State) => T): T { return useSyncExternalStore(store.sub, () => sel(state)); }

// --- copia de seguridad ---
export interface Backup { app: 'atril'; v: 1; date: number; state: State; scores: Imported[] }
export async function makeBackup(): Promise<Backup> { await flush(); return { app: 'atril', v: 1, date: Date.now(), state, scores: await idb.all<Imported>('scores') }; }
export function readBackup(text: string): Backup { let b: any; try { b = JSON.parse(text); } catch { throw new Error('El archivo está dañado o no es una copia de esta app.'); } if (b?.app !== 'atril' || !b.state?.settings || !Array.isArray(b.scores)) throw new Error('Ese archivo no es una copia de esta app.'); return b; }
/** Sustituye el progreso. La calibración se queda la de este dispositivo. */
export async function restoreBackup(b: Backup) { const cal = state.calib; for (const s of b.scores) await idb.put('scores', s.id, s); state = merge(b.state); state.calib = cal ?? null; await flush(); subs.forEach(f => f()); }
export const logTime = (kind: LogEntry['kind'], what: string, min: number) => { if (min < 0.3) return; store.set(s => { s.log = [...s.log.slice(-1500), { at: Date.now(), min: Math.round(min * 10) / 10, kind, what }]; const d = s.day, b = d?.blocks.find(x => x.id === d.active); if (d && b) { const m = (d.spent[b.id] ?? 0) + min; s.day = { ...d, spent: { ...d.spent, [b.id]: m }, done: m >= b.min * 0.7 && !d.done.includes(b.id) ? [...d.done, b.id] : d.done }; } }); };
export const markBlock = (id: string) => store.set(s => { if (s.day && !s.day.done.includes(id)) s.day = { ...s.day, done: [...s.day.done, id] }; });
