/** Modelo interno de partitura. Todo el tiempo musical va en ticks (480 por negra). */
export const PPQ = 480;
export type Hand = 'R' | 'L';
export interface Note { id: number; t: number; d: number; m: number; h: Hand; f?: number; sp?: string; v?: number }
export interface Measure { t: number; len: number; num: number; den: number; key: number }
export interface Tempo { t: number; bpm: number }
export interface Score { title: string; composer?: string; notes: Note[]; measures: Measure[]; tempos: Tempo[] }
export interface Step { i: number; t: number; notes: Note[]; bar: number }

export const endOf = (s: Score) => { const m = s.measures[s.measures.length - 1]; return m ? m.t + m.len : 0; };
export function sortNotes(n: Note[]): Note[] {
  n.sort((a, b) => a.t - b.t || a.m - b.m); n.forEach((x, i) => (x.id = i)); return n;
}
export function barAt(s: Score, t: number): number {
  let lo = 0, hi = s.measures.length - 1;
  while (lo < hi) { const k = (lo + hi + 1) >> 1; if (s.measures[k].t <= t) lo = k; else hi = k - 1; }
  return lo;
}
export const beatLen = (m: Measure) => (m.den === 8 && m.num % 3 === 0 && m.num > 3 ? PPQ * 1.5 : (PPQ * 4) / m.den);
/** Segundos desde el principio a la velocidad original. */
export function tickToSec(s: Score, t: number): number {
  let sec = 0; const T = s.tempos;
  for (let i = 0; i < T.length; i++) {
    const a = T[i].t, b = i + 1 < T.length ? T[i + 1].t : Infinity;
    if (t <= a) break;
    sec += ((Math.min(t, b) - a) / PPQ) * (60 / T[i].bpm);
  }
  return sec;
}
export function secToTick(s: Score, sec: number): number {
  const T = s.tempos; let acc = 0;
  for (let i = 0; i < T.length; i++) {
    const b = i + 1 < T.length ? T[i + 1].t : Infinity, len = ((b - T[i].t) / PPQ) * (60 / T[i].bpm);
    if (sec <= acc + len) return T[i].t + ((sec - acc) * T[i].bpm * PPQ) / 60;
    acc += len;
  }
  return 0;
}
export const bpmAt = (s: Score, t: number) => { let b = s.tempos[0]?.bpm ?? 90; for (const x of s.tempos) if (x.t <= t) b = x.bpm; return b; };
/** Agrupa las notas que se atacan a la vez. */
export function stepsOf(s: Score, hands: 'both' | Hand, from = 0, to = Infinity): Step[] {
  const out: Step[] = [];
  for (const n of s.notes) {
    if (n.t < from || n.t >= to || (hands !== 'both' && n.h !== hands)) continue;
    const l = out[out.length - 1];
    if (l && l.t === n.t) l.notes.push(n); else out.push({ i: out.length, t: n.t, notes: [n], bar: barAt(s, n.t) });
  }
  return out;
}
export const hasHand = (s: Score, h: Hand, from = 0, to = Infinity) => s.notes.some(n => n.h === h && n.t >= from && n.t < to);
/** Recorta los compases [a, b] y los pone al principio. */
export function slice(s: Score, a: number, b: number): Score {
  const ms = s.measures.slice(a, b + 1), t0 = ms[0].t, t1 = ms[ms.length - 1].t + ms[ms.length - 1].len;
  return {
    title: s.title, composer: s.composer,
    measures: ms.map(m => ({ ...m, t: m.t - t0 })),
    notes: sortNotes(s.notes.filter(n => n.t >= t0 && n.t < t1).map(n => ({ ...n, t: n.t - t0, d: Math.min(n.d, t1 - n.t) }))),
    tempos: [{ t: 0, bpm: bpmAt(s, t0) }, ...s.tempos.filter(x => x.t > t0 && x.t < t1).map(x => ({ t: x.t - t0, bpm: x.bpm }))],
  };
}
export function makeMeasures(end: number, sigs: { t: number; num: number; den: number }[], keys: { t: number; key: number }[], pickup = 0): Measure[] {
  const out: Measure[] = []; let t = 0;
  const sg = sigs.length ? [...sigs].sort((a, b) => a.t - b.t) : [{ t: 0, num: 4, den: 4 }], ks = keys.length ? [...keys].sort((a, b) => a.t - b.t) : [{ t: 0, key: 0 }];
  while (t < end || !out.length) {
    let s = sg[0], k = ks[0]; for (const x of sg) if (x.t <= t) s = x; for (const x of ks) if (x.t <= t) k = x;
    let len = (s.num * PPQ * 4) / s.den; if (!out.length && pickup > 0 && pickup < len) len = pickup;
    const nx = sg.find(x => x.t > t && x.t < t + len); if (nx) len = nx.t - t;   // cambio de compás a mitad
    out.push({ t, len, num: s.num, den: s.den, key: k.key }); t += len;
    if (out.length > 3000) break;
  }
  return out;
}

// --- nombres ---
const ES = ['Do', 'Re', 'Mi', 'Fa', 'Sol', 'La', 'Si'], EN = ['C', 'D', 'E', 'F', 'G', 'A', 'B'], BASE = [0, 2, 4, 5, 7, 9, 11];
export type Naming = 'es' | 'en';
/** Escribe la nota según la armadura: paso (0-6), alteración y octava. */
export function spell(m: number, key: number, sp?: string): { step: number; alt: number; oct: number } {
  if (sp) { const step = EN.indexOf(sp[0]), alt = [...sp.slice(1)].reduce((a, c) => a + (c === '#' ? 1 : -1), 0); return { step, alt, oct: Math.round((m - alt - BASE[step]) / 12) - 1 }; }
  const pc = ((m % 12) + 12) % 12, sharpK = key >= 0; let best = { step: 0, alt: 0, oct: 0 }, bc = 1e9;
  for (let step = 0; step < 7; step++) for (const alt of [-1, 0, 1]) {
    if (((BASE[step] + alt) % 12 + 12) % 12 !== pc) continue;
    const fifth = [0, 2, 4, -1, 1, 3, 5][step] + 7 * alt;          // posición en el círculo de quintas
    const lo = key - 1, hi = key + 5; let c = fifth < lo ? lo - fifth : fifth > hi ? fifth - hi : 0;
    if (c && (alt > 0) !== sharpK) c += key === 0 ? 0.2 : 0.6;
    if (c < bc) { bc = c; best = { step, alt, oct: Math.round((m - alt - BASE[step]) / 12) - 1 }; }
  }
  return best;
}
export function noteName(m: number, naming: Naming = 'es', key = 0, sp?: string): string {
  const s = spell(m, key, sp); return (naming === 'es' ? ES : EN)[s.step] + (s.alt > 0 ? '♯'.repeat(s.alt) : '♭'.repeat(-s.alt));
}
export const isBlack = (m: number) => [1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12);
export function keyName(key: number, naming: Naming = 'es') {
  const maj = ['Do♭', 'Sol♭', 'Re♭', 'La♭', 'Mi♭', 'Si♭', 'Fa', 'Do', 'Sol', 'Re', 'La', 'Mi', 'Si', 'Fa♯', 'Do♯'], me = ['C♭', 'G♭', 'D♭', 'A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯'];
  const min = ['La♭', 'Mi♭', 'Si♭', 'Fa', 'Do', 'Sol', 'Re', 'La', 'Mi', 'Si', 'Fa♯', 'Do♯', 'Sol♯', 'Re♯', 'La♯'], mne = ['A♭m', 'E♭m', 'B♭m', 'Fm', 'Cm', 'Gm', 'Dm', 'Am', 'Em', 'Bm', 'F♯m', 'C♯m', 'G♯m', 'D♯m', 'A♯m'];
  return naming === 'es' ? `${maj[key + 7]} mayor o ${min[key + 7]} menor` : `${me[key + 7]} / ${mne[key + 7]}`;
}
