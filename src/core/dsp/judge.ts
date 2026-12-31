import { Evidence, LOW, COUNT } from './detector';

export type Tolerance = 'indulgente' | 'normal' | 'estricta';
export interface Verdict { hits: number[]; unsure: number[]; missing: number[]; wrong: number[] }
const T = {
  indulgente: { hit: 0.09, miss: 0.02, extra: 0.6, sup: 0.34, fit: 0.5, odd: 0.42 },
  normal: { hit: 0.15, miss: 0.035, extra: 0.42, sup: 0.45, fit: 0.42, odd: 0.33 },
  estricta: { hit: 0.2, miss: 0.05, extra: 0.32, sup: 0.5, fit: 0.36, odd: 0.3 },
};
const HARM = new Set([12, 19, 24, 28, 31, 34, 36]);

const WRONG_FIT = 0.6;
/** Golpes, toses y roces activan muchas notas pegadas; un piano, no. */
export function isNoise(ev: Evidence, strong: number[]): boolean { if ((ev.drop ?? 0) > 11) return true; let n = 0; for (const a of ev.act) if (a > 0.3) n++; const close = strong.filter(m => strong.includes(m + 1)).length; return n >= 9 || close >= 2 || strong.length >= 6; }

/** Compara la evidencia con lo que se esperaba. Tres estados: bien, no seguro, falta; y notas ajenas claras. */
export function judge(ev: Evidence, expected: Iterable<number>, tol: Tolerance = 'normal'): Verdict {
  const t = T[tol], exp = [...new Set(expected)], v: Verdict = { hits: [], unsure: [], missing: [], wrong: [] };
  const a = (m: number) => (m >= LOW && m < LOW + COUNT ? ev.act[m - LOW] : 0), s = (m: number) => (m >= LOW && m < LOW + COUNT ? ev.sup[m - LOW] : 0);
  if (ev.fit < t.fit * 0.75) { v.unsure = exp; return v; }
  for (const m of exp) {
    const low = m - 12;
    if (exp.length <= 2 && !exp.includes(low) && a(low) > 0.3 && a(low) > a(m) * 0.5 && s(low) >= 0.6 && ev.odd[low - LOW] > t.odd) { v.missing.push(m); continue; } // suena la octava de abajo
    if ((a(m) >= t.hit && s(m) >= t.sup) || (a(m) >= t.hit * 0.4 && s(m) >= 0.85)) v.hits.push(m);
    else if (a(m) <= t.miss && s(m) < 0.75) v.missing.push(m);
    else v.unsure.push(m);
  }
  // una nota tapada por otra esperada más grave (octava, docena) no se puede distinguir: se da por buena
  for (const m of [...v.unsure, ...v.missing]) {
    const masked = v.hits.some(h => HARM.has(m - h)) && s(m) >= 0.5;
    if (masked) { v.hits.push(m); v.unsure = v.unsure.filter(x => x !== m); v.missing = v.missing.filter(x => x !== m); }
  }
  // para acusar hace falta seguridad: la nota ajena tiene que mantenerse en las dos miradas y sonar a piano, no a golpe ni a voz
  if (ev.fit >= (ev.stage === 2 ? Math.max(t.fit, WRONG_FIT) : t.fit)) {
    const strong: number[] = [];
    for (let i = 0; i < COUNT; i++) {
      const m = i + LOW; if (exp.includes(m)) continue;
      if (ev.act[i] >= t.extra && ev.sup[i] >= 0.6 && (!ev.first || ev.first[i] >= 0.2)) strong.push(m);
    }
    if (isNoise(ev, strong)) return v;
    for (const m of strong) {
      const ghost = v.hits.some(h => HARM.has(Math.abs(m - h)));            // armónico o subarmónico de algo correcto
      const overtone = exp.length > 1 && exp.some(h => HARM.has(m - h));     // en un acorde puede ser el brillo de una nota esperada
      if (ghost || overtone || m < 34) continue;
      const leak = v.hits.some(h => Math.abs(m - h) === 1);
      if (ev.act[m - LOW] >= (v.missing.length && !leak ? t.extra : Math.min(0.95, t.extra + 0.35))) v.wrong.push(m);
    }
  }
  return v;
}
/** Transcripción libre y prudente: solo notas claras. */
export function transcribe(ev: Evidence): { midi: number; confidence: number }[] {
  if (ev.fit < 0.6 || isNoise(ev, [...ev.act.keys()].filter(i => ev.act[i] > 0.4).map(i => i + LOW))) return [];
  const c: { midi: number; confidence: number }[] = [];
  for (let i = 0; i < COUNT; i++) if (ev.act[i] > 0.3 && ev.sup[i] >= 0.6) c.push({ midi: i + LOW, confidence: Math.min(1, ev.act[i]) * ev.fit });
  return c.filter(n => !c.some(o => o !== n && HARM.has(n.midi - o.midi) && o.confidence > n.confidence * 1.4)).slice(0, 8);
}
