import { Note, PPQ } from './model';
const G1 = PPQ / 8, G2 = PPQ / 6;    // fusas y seisillos
export const snap = (t: number) => { const a = Math.round(t / G1) * G1, b = Math.round(t / G2) * G2; return Math.abs(t - a) <= Math.abs(t - b) + 4 ? a : b; };
/** Ajusta inicios y duraciones a la rejilla y elimina duplicados y solapes de la misma tecla. */
export function quantize(notes: Note[]): Note[] {
  const seen = new Map<string, Note>(), out: Note[] = [];
  for (const n of [...notes].sort((a, b) => a.t - b.t || b.d - a.d)) {
    const t = snap(n.t), e = snap(n.t + n.d), d = Math.max(G1, e - t), k = `${t}:${n.m}`, o = seen.get(k);
    if (o) { o.d = Math.max(o.d, d); if (o.h !== n.h) o.h = o.m >= 60 ? 'R' : 'L'; continue; }
    const q = { ...n, t, d }; seen.set(k, q); out.push(q);
  }
  const last = new Map<number, Note>();
  for (const n of out.sort((a, b) => a.t - b.t || a.m - b.m)) { const p = last.get(n.m); if (p && p.t + p.d > n.t) p.d = Math.max(G1, n.t - p.t); last.set(n.m, n); }
  return out;
}
/** 0..1: cuánto se separan los inicios de la rejilla. Alto = MIDI grabado a mano, sin compases fiables. */
export function looseness(ts: number[]): number {
  if (!ts.length) return 0; const g = PPQ / 4;
  return ts.reduce((s, t) => { const r = Math.min(Math.abs(t - Math.round(t / g) * g), Math.abs(t - Math.round(t / (PPQ / 3)) * (PPQ / 3))); return s + r / 30; }, 0) / ts.length;
}
