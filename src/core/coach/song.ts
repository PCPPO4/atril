import { Score, hasHand, Hand } from '../score/model';
import { fragments, Version } from '../score/arrange';
import { Mode, PassResult, Rules, RULES } from '../matcher/practice';

export type Stage = 'escuchar' | 'derecha' | 'izquierda' | 'juntas' | 'tempo' | 'unir' | 'hecho';
export const STAGES: Stage[] = ['escuchar', 'derecha', 'izquierda', 'juntas', 'tempo', 'unir', 'hecho'];
export const STAGE_NAME: Record<Stage, string> = { escuchar: 'Escuchar', derecha: 'Mano derecha', izquierda: 'Mano izquierda', juntas: 'Juntas, lento', tempo: 'A tempo', unir: 'Unir con lo anterior', hecho: 'Aprendido' };
const SPEED: Record<Stage, [number, number]> = { escuchar: [1, 1], derecha: [0.6, 0.8], izquierda: [0.6, 0.8], juntas: [0.5, 0.7], tempo: [0.7, 1], unir: [0.85, 1], hecho: [1, 1] };
export interface Frag { a: number; b: number; stage: Stage; rate: number; cleans: number; fails: number; passes: number; secs: number; due: number; box: number; postponed?: number }
export interface SongProgress { id: string; title: string; version: Version; frags: Frag[]; started: number; last: number; view?: number; full?: { date: number; accuracy: number; rate: number }[]; done?: number; due?: number; box?: number; trans?: number }
export interface Task { frag: number; bars: [number, number]; hands: 'both' | Hand; rate: number; mode: Mode; stage: Stage }

const DAY = 864e5; export const BOXES = [1, 3, 7, 14, 30, 60, 120];
export const today = (now = Date.now()) => { const d = new Date(now); d.setHours(0, 0, 0, 0); return d.getTime(); };
export function newProgress(id: string, s: Score, version: Version, size = 4, now = Date.now()): SongProgress {
  return { id, title: s.title, version, started: now, last: now, frags: fragments(s, size).map(([a, b]) => ({ a, b, stage: 'escuchar', rate: 1, cleans: 0, fails: 0, passes: 0, secs: 0, due: 0, box: 0 })) };
}
export function stagesFor(s: Score, f: Frag, first: boolean): Stage[] {
  const t0 = s.measures[f.a].t, e = s.measures[f.b], t1 = e.t + e.len, r = hasHand(s, 'R', t0, t1), l = hasHand(s, 'L', t0, t1);
  return STAGES.filter(x => (x === 'derecha' ? r : x === 'izquierda' ? l : x === 'juntas' ? r && l : x === 'unir' ? !first : true));
}
const range = (s: Score, a: number, b: number) => ({ t0: s.measures[a].t, t1: s.measures[b].t + s.measures[b].len });
export function taskFor(s: Score, p: SongProgress, i: number): Task {
  const f = p.frags[i], st = f.stage, prev = p.frags[i - 1]; const bars: [number, number] = st === 'unir' && prev ? [prev.a, f.b] : [f.a, f.b], { t0, t1 } = range(s, ...bars);
  const hands: Task['hands'] = st === 'derecha' ? 'R' : st === 'izquierda' ? 'L' : hasHand(s, 'R', t0, t1) && hasHand(s, 'L', t0, t1) ? 'both' : hasHand(s, 'R', t0, t1) ? 'R' : 'L';
  return { frag: i, bars, hands, rate: f.rate, mode: st === 'escuchar' ? 'escuchar' : 'aprender', stage: st };
}
/** Siguiente fragmento por aprender, en orden musical; salta lo aplazado para otro día. */
export function nextFrag(p: SongProgress, now = Date.now()): number {
  const i = p.frags.findIndex(f => f.stage !== 'hecho' && (f.postponed ?? 0) <= now); return i >= 0 ? i : p.frags.findIndex(f => f.stage !== 'hecho');
}
/** Fragmento más débil entre los ya empezados (o vencidos para repaso). */
export function weakestFrag(p: SongProgress, now = Date.now()): number {
  let b = -1, bs = 0; p.frags.forEach((f, i) => { if (!f.passes) return; const due = f.stage === 'hecho' && f.due <= now ? 1 : 0, v = f.fails + due + (f.stage === 'hecho' ? 0 : 0.5); if (v > bs) { bs = v; b = i; } }); return b;
}
export function advance(s: Score, p: SongProgress, i: number): Stage { const f = p.frags[i], l = stagesFor(s, f, i === 0), k = l.indexOf(f.stage); f.stage = l[Math.min(l.length - 1, Math.max(0, k) + 1)]; f.rate = SPEED[f.stage][0]; f.cleans = 0; if (f.stage === 'hecho') { f.box = 0; f.due = today() + DAY; } return f.stage; }
/** Aplica el resultado de una pasada. Devuelve qué ha cambiado para contarlo en pantalla. */
export function applyPass(s: Score, p: SongProgress, i: number, r: PassResult, rules: Rules = RULES, now = Date.now()): 'sigue' | 'sube' | 'etapa' | 'repasado' {
  const f = p.frags[i]; p.last = now; f.passes++; f.secs += r.seconds; f.fails = f.fails * 0.7 + r.results.filter(x => x.fails).length / Math.max(1, r.steps) * 3; f.rate = r.rate;
  if (f.stage === 'hecho') { f.box = r.clean ? Math.min(BOXES.length - 1, f.box + 1) : 0; f.due = today(now) + BOXES[f.box] * DAY; return 'repasado'; }
  if (!r.clean) { f.cleans = 0; return 'sigue'; }
  f.cleans += r.perfect ? rules.cleansToSpeed : 1; if (f.cleans < rules.cleansToSpeed) return 'sigue';
  f.cleans = 0; const goal = SPEED[f.stage][1]; if (f.rate >= goal - 0.011) { advance(s, p, i); f.secs = 0; return 'etapa'; }
  f.rate = Math.min(goal, Math.round(f.rate * rules.speedBy * 100) / 100); return 'sube';
}
export const songPercent = (p: SongProgress) => Math.round((100 * p.frags.reduce((a, f) => a + STAGES.indexOf(f.stage), 0)) / (p.frags.length * (STAGES.length - 1)));
export function reviewSong(p: SongProgress, ok: boolean, now = Date.now()) { p.box = ok ? Math.min(BOXES.length - 1, (p.box ?? -1) + 1) : 0; p.due = today(now) + BOXES[p.box] * DAY; }
