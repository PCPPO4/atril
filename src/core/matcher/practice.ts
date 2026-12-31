import { Evidence } from '../dsp/detector';
import { judge, Tolerance } from '../dsp/judge';
import { Hand, Score, Step, stepsOf, tickToSec, secToTick, endOf, beatLen, barAt } from '../score/model';

export type Mode = 'escuchar' | 'aprender' | 'esperar' | 'volver' | 'ritmo' | 'tempo' | 'memoria' | 'vista' | 'concierto';
export const isTimed = (m: Mode) => m === 'tempo' || m === 'ritmo' || m === 'vista' || m === 'concierto';
export interface Rules {
  backAt: number; restartAt: number; slowBy: number; cleansToSpeed: number; speedBy: number; minRate: number; maxRate: number;
  backTo: 'nota' | 'compas' | 'fragmento'; allowed: number; doubtSec: number; cleanNotes: number; tolMic: number; tolMidi: number; stuckMin: number;
}
export const RULES: Rules = { backAt: 2, restartAt: 3, slowBy: 0.85, cleansToSpeed: 2, speedBy: 1.15, minRate: 0.3, maxRate: 1.5, backTo: 'compas', allowed: 0, doubtSec: 2, cleanNotes: 0.95, tolMic: 0.12, tolMidi: 0.08, stuckMin: 6 };
export type NoteState = 'ok' | 'fail' | 'doubt' | 'miss';
export interface StepResult { fails: number; dev?: number; doubt?: boolean; miss?: boolean; wrong?: number[] }
export interface PassResult { steps: number; right: number; doubts: number; accuracy: number; timing: number; bias: number; clean: boolean; perfect: boolean; rate: number; results: StepResult[]; seconds: number }
export type Out =
  | { type: 'step'; idx: number; doubt?: boolean } | { type: 'wrong'; idx: number; midi: number[]; count: number }
  | { type: 'back'; idx: number; why: 'compas' | 'fragmento' | 'nota' } | { type: 'rate'; rate: number; why: 'baja' | 'sube' }
  | { type: 'finger'; idx: number } | { type: 'suggest'; what: 'separar' | 'reducir'; bar: number } | { type: 'unsure'; idx: number } | { type: 'offer'; idx: number }
  | { type: 'partial'; idx: number; missing: number[] } | { type: 'pass'; result: PassResult };

export interface PracticeOptions { score: Score; hands: 'both' | Hand; mode: Mode; rate: number; rules?: Partial<Rules>; tolerance?: Tolerance; mic?: boolean; countIn?: number; emit?: (o: Out) => void }

/** Sigue lo que tocas dentro de una partitura. No sabe nada del navegador: recibe eventos y la hora. */
export class Practice {
  readonly steps: Step[]; readonly rules: Rules; idx = 0; rate: number; got = new Set<number>(); status = new Map<number, NoteState>(); results: StepResult[] = [];
  running = false; finished = false; waiting = false; showFinger = false; offered = false; cleans = 0;
  private fails = new Map<number, number>(); private anchor: { tick: number; time: number } | null = null; private prevHit: { time: number; idx: number } | null = null;
  private lastFail = -9; private doneOnset = -1; private doubtAt = 0; private doubts = 0; private t0 = 0; private began = 0; private lastStep: { time: number; last: number; notes: number[] } = { time: -9, last: -9, notes: [] };
  private onsets = new Map<number, number>(); private used = new Map<number, Set<number>>(); private emit: (o: Out) => void; private firstGot = 0;
  constructor(readonly o: PracticeOptions) {
    this.steps = stepsOf(o.score, o.hands); this.rules = { ...RULES, ...o.rules }; this.rate = o.rate; this.emit = o.emit ?? (() => {}); this.results = this.steps.map(() => ({ fails: 0 }));
  }
  get timed() { return isTimed(this.o.mode); }
  /** Empieza una pasada. En los modos a tempo, `now` es el inicio de la cuenta atrás. */
  start(now: number) {
    this.idx = 0; this.got.clear(); this.status.clear(); this.results = this.steps.map(() => ({ fails: 0 })); this.finished = false; this.running = true; this.waiting = !this.timed; this.lastStep = { time: -9, last: -9, notes: [] }; this.lastTake = -9; this.anchor = null; this.prevHit = null; this.offered = false; this.doubts = 0; this.doubtAt = 0; this.began = now; this.onsets.clear(); this.used.clear();
    const m = this.o.score.measures[0], beat = (tickToSec(this.o.score, beatLen(m)) || 0.6) / this.rate; this.t0 = now + beat * (this.o.countIn ?? 0);
  }
  stop() { this.running = false; }
  setRate(r: number, now?: number) { const p = now === undefined ? 0 : this.position(now); this.rate = Math.min(this.rules.maxRate, Math.max(this.rules.minRate, r)); if (now !== undefined && this.timed) this.t0 = now - this.sec(p); else if (now !== undefined && this.anchor) this.anchor = { tick: p, time: now }; }
  private sec(t: number) { return tickToSec(this.o.score, t) / this.rate; }
  private tol(gap: number) { return Math.max(this.o.mic === false ? this.rules.tolMidi : this.rules.tolMic, gap * 0.18); }
  startTime() { return this.t0; }
  timeOf(tick: number) { return this.t0 + this.sec(tick); }
  /** Posición del cursor en ticks (negativa durante la cuenta atrás). */
  position(now: number): number {
    if (this.timed) { const s = (now - this.t0) * this.rate; return s < 0 ? (s / tickToSec(this.o.score, 480)) * 480 : Math.min(endOf(this.o.score), secToTick(this.o.score, s)); }
    const st = this.steps[this.idx]; if (!st) return endOf(this.o.score); if (!this.anchor) return st.t;
    const p = secToTick(this.o.score, tickToSec(this.o.score, this.anchor.tick) + (now - this.anchor.time) * this.rate); this.waiting = p >= st.t; return Math.min(st.t, p);
  }
  expected(): number[] { const s = this.steps[this.idx]; return s ? [...new Set(s.notes.map(n => n.m))] : []; }
  /** Llamar en cada fotograma. */
  tick(now: number) {
    if (!this.running) return;
    if (this.timed) {
      const lag = this.o.mic === false ? 0.3 : 0.5;
      while (this.idx < this.steps.length && now > this.timeOf(this.steps[this.idx].t) + lag) this.settle(this.idx++);
      if (this.idx >= this.steps.length && now > this.timeOf(endOf(this.o.score)) + 0.1) this.finish(now);
    } else if (this.doubtAt && !this.offered && now - this.doubtAt > this.rules.doubtSec) { this.offered = true; this.emit({ type: 'offer', idx: this.idx }); }
  }
  private settle(i: number) {
    const s = this.steps[i], r = this.results[i]; let miss = 0, dbt = 0; for (const n of s.notes) { const v = this.status.get(n.id); if (v === 'doubt') dbt++; else if (v !== 'ok') { this.status.set(n.id, 'miss'); miss++; } }
    if (miss) { r.miss = true; r.fails++; } if (dbt) r.doubt = true; this.emit({ type: 'step', idx: i, doubt: !!dbt });
  }
  // --- entrada por micrófono ---
  evidence(ev: Evidence, time: number) {
    if (!this.running) return;
    if (this.timed) { this.timedEvidence(ev, time); return; }
    if (ev.id === this.doneOnset) return; const st = this.steps[this.idx]; if (!st || this.echo(ev, time)) return;
    const rest = this.expected().filter(m => !this.got.has(m)), v = judge(ev, this.expected(), this.o.tolerance);
    if (this.o.mode === 'ritmo') return;
    const news = v.hits.filter(m => rest.includes(m)); if (news.length) { this.take(news, time); if (this.got.size === this.expected().length) { this.doneOnset = ev.id; this.complete(false); return; } }
    if (ev.stage === 1) return;
    if (!news.length && this.catchUp(ev, time)) return;
    const recent = time - this.lastStep.time < 0.3 ? this.lastStep.notes : [], wrong = v.wrong.filter(m => !recent.includes(m));
    if (wrong.length) { if (ev.gain >= 0.22) this.fail(wrong, time); return; }
    if ((ev.drop ?? 0) > 14) return;      // un golpe seco: ni fallo ni duda
    const uns = v.unsure.filter(m => rest.includes(m));
    if (uns.length) {
      this.doubts++; if (!this.doubtAt) this.doubtAt = time; this.emit({ type: 'unsure', idx: this.idx });
      if (this.doubts >= 2) { this.doneOnset = ev.id; if (!this.got.size) this.firstGot = time; this.complete(true); return; }    // la duda nunca bloquea
    }
    const left = this.expected().filter(m => !this.got.has(m)); if (this.got.size && left.length) this.emit({ type: 'partial', idx: this.idx, missing: left });
  }
  /** Rebotes del mismo ataque (segunda cuerda, acorde un poco desplegado, tecla que vuelve) y sonidos sin energía propia. */
  private echo(ev: Evidence, time: number): boolean {
    if (ev.gain < 0.12) return true; const p = this.lastStep, st = this.steps[this.idx], pr = this.steps[this.idx - 1]; if (!st || !pr) return false;
    return time - p.last < Math.min(0.14, (this.sec(st.t) - this.sec(pr.t)) * 0.55);
  }
  /** Si no se oyó una nota y la persona siguió, lo que suena encaja con el paso siguiente y llega a su hora: el anterior queda en duda y seguimos con ella. */
  private catchUp(ev: Evidence, time: number): boolean {
    const p = this.prevHit; if (!p || p.idx !== this.idx - 1) return false; const t0 = this.sec(this.steps[p.idx].t), el = time - p.time, at = (i: number) => this.sec(this.steps[i].t) - t0;
    for (let j = this.idx + 1; j <= this.idx + 4 && j < this.steps.length; j++) {
      const back = at(j) - at(j - 1), ahead = j + 1 < this.steps.length ? at(j + 1) - at(j) : back; if (el < at(j) - back * 0.4 || el > at(j) + Math.min(ahead * 0.6, at(j) * 0.45) + 0.1) continue;
      const want = [...new Set(this.steps[j].notes.map(n => n.m))], v = judge(ev, want, this.o.tolerance); if (v.hits.length < want.length || v.wrong.length) continue;
      while (this.idx < j) { this.firstGot = p.time + at(this.idx); this.complete(true); } this.take(want, time); this.doneOnset = ev.id; this.complete(false); return true;
    }
    return false;
  }
  private window(time: number): Step[] { return this.steps.slice(Math.max(0, this.idx - 1), this.idx + 6).filter(s => Math.abs(this.timeOf(s.t) - time) < 0.3); }
  private timedEvidence(ev: Evidence, time: number) {
    const w = this.window(time); if (!w.length) return;
    if (this.o.mode === 'ritmo') { if (!this.onsets.has(ev.id)) { this.onsets.set(ev.id, 1); this.tap(time); } return; }
    const v = judge(ev, w.flatMap(s => s.notes.map(n => n.m)), this.o.tolerance); const used = this.used.get(ev.id) ?? new Set<number>(); this.used.set(ev.id, used); for (const m of v.hits) if (!used.has(m) && this.timedHit(m, time)) used.add(m);
    if (ev.stage === 2) {
      for (const m of v.unsure) { if (used.has(m)) continue; const n = w.flatMap(s => s.notes).filter(n => n.m === m && !this.status.has(n.id))[0]; if (n) this.status.set(n.id, 'doubt'); }
      if (v.wrong.length) this.timedWrong(v.wrong, time);
    }
  }
  private timedWrong(midi: number[], time: number) { const near = this.window(time).sort((a, b) => Math.abs(this.timeOf(a.t) - time) - Math.abs(this.timeOf(b.t) - time))[0]; if (!near) return; const r = this.results[near.i]; r.fails++; r.wrong = midi; this.emit({ type: 'wrong', idx: near.i, midi, count: r.fails }); }
  private timedHit(m: number, time: number): boolean {
    let best: Step | null = null, bd = 0.3; for (const s of this.window(time)) { const n = s.notes.find(n => n.m === m); if (!n || this.status.get(n.id) === 'ok') continue; const d = Math.abs(this.timeOf(s.t) - time); if (d < bd) { bd = d; best = s; } }
    if (!best) return false; for (const n of best.notes) if (n.m === m) this.status.set(n.id, 'ok'); const r = this.results[best.i]; r.dev ??= time - this.timeOf(best.t); return true;
  }
  private tap(time: number) {
    let best: Step | null = null, bd = 0.3; for (const s of this.window(time)) if (this.results[s.i].dev === undefined) { const d = Math.abs(this.timeOf(s.t) - time); if (d < bd) { bd = d; best = s; } }
    if (!best) { this.timedWrong([], time); return; } this.results[best.i].dev = time - this.timeOf(best.t); for (const n of best.notes) this.status.set(n.id, 'ok');
  }
  // --- entrada exacta: MIDI o teclado en pantalla ---
  note(midi: number, time: number) {
    if (!this.running) return;
    if (this.timed) { if (this.o.mode === 'ritmo') this.tap(time); else if (!this.timedHit(midi, time) && !this.window(time).some(s => s.notes.some(n => n.m === midi))) this.timedWrong([midi], time); return; }
    const exp = this.expected(); if (!exp.length) return;
    if (exp.includes(midi)) { if (this.got.size && time - this.firstGot > 1.5) { this.got.clear(); } this.take([midi], time); if (this.got.size === exp.length) this.complete(false); return; }
    if (this.lastStep.notes.includes(midi) && time - this.lastStep.time < 0.12) return;
    this.fail([midi], time);
  }
  private lastTake = -9;
  private take(ms: number[], time: number) { this.lastTake = time; if (!this.got.size) this.firstGot = time; for (const m of ms) { this.got.add(m); for (const n of this.steps[this.idx].notes) if (n.m === m) this.status.set(n.id, 'ok'); } }
  /** Botón «la he tocado bien». */
  accept(now: number) { if (this.running && !this.timed && this.steps[this.idx]) { if (!this.got.size) this.firstGot = now; this.complete(true); } }
  private complete(doubt: boolean) {
    const s = this.steps[this.idx], r = this.results[this.idx], time = this.firstGot; for (const n of s.notes) this.status.set(n.id, doubt && !this.got.has(n.m) ? 'doubt' : r.fails ? 'fail' : 'ok'); if (doubt) r.doubt = true;
    if (this.prevHit && this.prevHit.idx === this.idx - 1 && !r.fails) { const gap = this.sec(s.t) - this.sec(this.steps[this.idx - 1].t); if (gap < 4) r.dev = time - this.prevHit.time - gap; }
    if (!r.fails) { const f = this.fails.get(this.idx) ?? 0; if (f > 1) this.fails.set(this.idx, f - 1); else this.fails.delete(this.idx); }
    this.prevHit = { time, idx: this.idx }; this.lastStep = { time, last: Math.max(time, this.lastTake), notes: s.notes.map(n => n.m) }; this.anchor = { tick: s.t, time };
    const i = this.idx++; this.clearPoint(); this.emit({ type: 'step', idx: i, doubt }); if (this.idx >= this.steps.length) this.finish(time);
  }
  private clearPoint() { this.got.clear(); this.doubts = 0; this.doubtAt = 0; this.offered = false; this.showFinger = false; }
  private fail(midi: number[], time: number) {
    if (time - this.lastFail < 0.3) return; this.lastFail = time; const i = this.idx, r = this.results[i], n = (this.fails.get(i) ?? 0) + 1; this.fails.set(i, n); r.fails++; r.wrong = midi;
    this.emit({ type: 'wrong', idx: i, midi, count: n }); const R = this.rules, m = this.o.mode;
    if (m === 'esperar') return;
    if (m === 'volver') { if (n > R.allowed) this.goBack(R.backTo); return; }
    if (n >= R.backAt) { this.showFinger = true; this.emit({ type: 'finger', idx: i }); }
    if (n === R.backAt) this.goBack('compas');
    else if (n === R.restartAt) { this.changeRate(this.rate * R.slowBy, 'baja'); this.goBack('fragmento'); }
    else if (n > R.restartAt) { this.fails.set(i, R.backAt - 1); this.emit({ type: 'suggest', what: this.o.hands === 'both' ? 'separar' : 'reducir', bar: this.steps[i].bar }); }
  }
  private changeRate(r: number, why: 'baja' | 'sube') { const x = Math.min(R1(this.rules.maxRate), Math.max(this.rules.minRate, R1(r))); if (Math.abs(x - this.rate) > 0.004) { this.rate = x; this.emit({ type: 'rate', rate: x, why }); } }
  private goBack(to: Rules['backTo']) {
    const bar = this.steps[this.idx].bar; let j = this.idx; if (to === 'fragmento') j = 0; else if (to === 'compas') { const target = this.steps.findIndex(s => s.bar === bar); j = target === this.idx ? Math.max(0, this.steps.findIndex(s => s.bar >= bar - 1)) : target; }
    const fin = this.showFinger; for (let k = j; k <= this.idx; k++) for (const n of this.steps[k].notes) this.status.delete(n.id); this.idx = j; this.anchor = null; this.prevHit = null; this.clearPoint(); this.showFinger = fin; this.emit({ type: 'back', idx: j, why: to });
  }
  jump(tick: number) { const j = this.steps.findIndex(s => s.t >= tick); if (j < 0 || this.timed) return; this.idx = j; this.anchor = null; this.prevHit = null; this.clearPoint(); }
  private finish(now: number) {
    this.running = false; this.finished = true; const R = this.results, n = R.length || 1, bad = R.filter(r => r.fails).length, right = n - bad, devs = R.filter(r => r.dev !== undefined && Math.abs(r.dev) < 3).map(r => r.dev!);
    // un retraso constante es del micrófono, no de quien toca: a tempo se mide la regularidad alrededor de él
    const sd = [...devs].sort((x, y) => x - y), lag = this.timed && devs.length > 3 ? Math.max(-0.18, Math.min(0.18, sd[sd.length >> 1])) : 0; let okT = 0; R.forEach((r, i) => { if (r.dev === undefined) return; const gap = i ? this.sec(this.steps[i].t) - this.sec(this.steps[i - 1].t) : 1; if (Math.abs(r.dev - lag) <= this.tol(this.timed ? 0 : gap)) okT++; });
    const accuracy = right / n, timing = devs.length ? okT / devs.length : 1, md = [...devs].sort((a, b) => a - b), bias = md.length ? md[md.length >> 1] : 0;
    const clean = accuracy >= this.rules.cleanNotes - 1e-9 && timing >= 0.65, perfect = accuracy === 1 && timing >= 0.9 && !R.some(r => r.doubt);
    const result: PassResult = { steps: n, right, doubts: R.filter(r => r.doubt).length, accuracy, timing, bias, clean, perfect, rate: this.rate, results: R.map(r => ({ ...r })), seconds: now - this.began };
    this.emit({ type: 'pass', result });
  }
}
const R1 = (x: number) => Math.round(x * 100) / 100;
export { barAt };
