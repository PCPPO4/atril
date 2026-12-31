import { Hand, Measure, Note, PPQ, Score, barAt, sortNotes, beatLen } from './model';

export type Version = 'melodia' | 'bajo' | 'acordes' | 'original';
export const VERSIONS: { id: Version; name: string; hint: string }[] = [
  { id: 'melodia', name: 'Solo melodía', hint: 'Una mano' },
  { id: 'bajo', name: 'Melodía y bajo', hint: 'Dos manos, notas largas en la izquierda' },
  { id: 'acordes', name: 'Melodía y acordes', hint: 'Dos manos, acordes en bloque' },
  { id: 'original', name: 'Original', hint: 'Tal como está en el archivo' },
];
/** Línea superior de la mano derecha. */
export function melodyOf(s: Score): Note[] {
  const src = s.notes.some(n => n.h === 'R') ? s.notes.filter(n => n.h === 'R') : s.notes, out: Note[] = []; const groups = new Map<number, Note>();
  for (const n of src) { const g = groups.get(n.t); if (!g || n.m > g.m) groups.set(n.t, n); }
  for (const n of [...groups.values()].sort((a, b) => a.t - b.t)) {
    const p = out[out.length - 1];
    if (p && p.t + p.d > n.t + 1) { if (n.m < p.m - 4 && p.d >= PPQ * 0.75) continue; p.d = n.t - p.t; }  // acompañamiento bajo una nota larga
    out.push({ ...n, h: 'R' });
  }
  return out;
}
/** Tramos de acompañamiento: medio compás en 4/4, compás entero en 3/4 y 6/8 a medios. */
function spans(m: Measure): [number, number][] {
  const b = beatLen(m), beats = Math.max(1, Math.round(m.len / b)); if (beats === 4) return [[m.t, m.len / 2], [m.t + m.len / 2, m.len / 2]];
  if (beats === 2 && m.den === 8) return [[m.t, b], [m.t + b, b]]; return [[m.t, m.len]];
}
const QUAL: [string, number[]][] = [['', [0, 4, 7]], ['m', [0, 3, 7]], ['dim', [0, 3, 6]], ['7', [0, 4, 7, 10]], ['sus4', [0, 5, 7]]];
export function chordOf(notes: { m: number; w: number }[], bass?: number): { root: number; q: string; iv: number[] } | null {
  if (!notes.length) return null; const h = Array(12).fill(0); for (const n of notes) h[n.m % 12] += n.w; const tot = h.reduce((a, b) => a + b, 0);
  let best = null as { root: number; q: string; iv: number[] } | null, bs = -1e9;
  for (let r = 0; r < 12; r++) for (const [q, iv] of QUAL) {
    let c = 0; for (const i of iv) c += h[(r + i) % 12]; const miss = iv.filter(i => h[(r + i) % 12] < tot * 0.03).length;
    const v = c / tot - miss * 0.14 - (q === 'sus4' ? 0.12 : q === '7' ? 0.1 : q === 'dim' ? 0.08 : 0) + (bass !== undefined && bass % 12 === r ? 0.22 : 0); if (v > bs) { bs = v; best = { root: r, q, iv }; }
  }
  return best;
}
export function makeVersion(s: Score, v: Version): Score {
  if (v === 'original') return s;
  const mel = melodyOf(s).map(n => ({ ...n })), left: Note[] = [], anyL = s.notes.some(n => n.h === 'L');
  if (v !== 'melodia') for (const m of s.measures) for (const [t, len] of spans(m)) {
    const snd = s.notes.filter(n => n.t < t + len && n.t + n.d > t + 5); if (!snd.length) continue;
    const low = snd.filter(n => n.h === 'L'); if (anyL && !low.length) continue; const pool = low.length ? low : snd, b = pool.reduce((a, n) => (n.m < a.m ? n : a)).m;
    if (v === 'bajo') { let x = b; while (x < 41) x += 12; while (x > 57) x -= 12; if (low.length) left.push({ id: 0, t, d: len, m: x, h: 'L' }); continue; }
    const c = chordOf(snd.map(n => ({ m: n.m, w: Math.min(n.t + n.d, t + len) - Math.max(n.t, t) })), low.length ? b : undefined); if (!c) continue;
    const top = Math.min(...mel.filter(n => n.t < t + len && n.t + n.d > t).map(n => n.m), 72), pcs = c.iv.slice(0, 3).map(i => (c.root + i) % 12);
    // inversión más cercana a Do3-Sol3
    let bestCh: number[] = [], bc = 1e9; for (let k = 0; k < 3; k++) for (const base of [36, 48]) { const o = [pcs[k], pcs[(k + 1) % 3], pcs[(k + 2) % 3]]; let x = base + o[0]; const ch = [x]; for (let i = 1; i < 3; i++) { let y = base + o[i]; while (y <= x) y += 12; ch.push(y); x = y; } const pr = left.length ? left[left.length - 1].m : 55, co = Math.abs(ch[2] - 55) + Math.abs(ch[2] - pr) * 0.5 + (ch[2] >= top ? 30 : 0) + (ch[0] < 43 ? 6 : 0); if (co < bc) { bc = co; bestCh = ch; } }
    for (const m2 of bestCh) left.push({ id: 0, t, d: len, m: m2, h: 'L' });
  }
  return { ...s, notes: sortNotes([...mel.map(n => ({ ...n, f: undefined })), ...left]) };
}
export function transpose(s: Score, semi: number): Score {
  if (!semi) return s; let dk = ((semi * 7) % 12 + 12) % 12; if (dk > 6) dk -= 12;
  const nk = (k: number) => { let x = k + dk; if (x > 6) x -= 12; if (x < -6) x += 12; return x; };
  return { ...s, notes: s.notes.map(n => ({ ...n, m: n.m + semi, sp: undefined })), measures: s.measures.map(m => ({ ...m, key: nk(m.key) })) };
}
/** Lleva a la octava más cercana lo que no cabe en el teclado. */
export function fitRange(s: Score, lo = 36, hi = 96): { score: Score; moved: number } {
  let moved = 0; const notes = s.notes.map(n => { let m = n.m; while (m < lo) m += 12; while (m > hi) m -= 12; if (m !== n.m) moved++; return m === n.m ? n : { ...n, m }; });
  if (!moved) return { score: s, moved }; const seen = new Set<string>();
  return { score: { ...s, notes: sortNotes(notes.filter(n => { const k = n.t + ':' + n.m; if (seen.has(k)) return false; seen.add(k); return true; }).map(n => ({ ...n }))) }, moved };
}
/** Transposición que deja menos notas fuera; prefiere quedarse cerca. */
export function bestTranspose(s: Score, lo = 36, hi = 96): number {
  let b = 0, bc = 1e9; for (let x = -12; x <= 12; x++) { const out = s.notes.filter(n => n.m + x < lo || n.m + x > hi).length, c = out * 10 + Math.abs(x); if (c < bc) { bc = c; b = x; } } return b;
}
export function setHand(s: Score, ids: Set<number>, h: Hand): Score { return { ...s, notes: s.notes.map(n => (ids.has(n.id) ? { ...n, h, f: undefined } : n)) }; }

/** Dificultad de 1 a 10 con el motivo principal. */
export function difficulty(s: Score): { level: number; why: string[] } {
  const N = s.notes.length; if (!N) return { level: 1, why: [] };
  const bpm = s.tempos.reduce((a, x) => a + x.bpm, 0) / s.tempos.length, sec = (h: Hand) => {
    const st = new Map<number, number[]>(); for (const n of s.notes) if (n.h === h) st.set(n.t, [...(st.get(n.t) ?? []), n.m]);
    const ts = [...st.keys()].sort((a, b) => a - b); if (ts.length < 2) return { rate: 0, poly: 1, span: 0, leap: 0, n: ts.length };
    const io = ts.slice(1).map((t, i) => t - ts[i]).sort((a, b) => a - b), fast = io[Math.floor(io.length * 0.25)] / PPQ * (60 / bpm);
    const ch = [...st.values()], poly = ch.reduce((a, c) => a + c.length, 0) / ch.length, sp = ch.map(c => Math.max(...c) - Math.min(...c)).sort((a, b) => a - b);
    let leap = 0; for (let i = 1; i < ts.length; i++) { const a = st.get(ts[i - 1])!, b = st.get(ts[i])!; if (Math.abs(a.reduce((x, y) => x + y, 0) / a.length - b.reduce((x, y) => x + y, 0) / b.length) > 9) leap++; }
    return { rate: 1 / Math.max(0.05, fast), poly, span: sp[Math.floor(sp.length * 0.9)], leap: leap / ts.length, n: ts.length };
  };
  const R = sec('R'), L = sec('L'), both = R.n > 0 && L.n > 0, rt = new Set(s.notes.filter(n => n.h === 'R').map(n => n.t)), lt = new Set(s.notes.filter(n => n.h === 'L').map(n => n.t));
  let indep = 0; for (const t of lt) if (!rt.has(t)) indep++; for (const t of rt) if (!lt.has(t)) indep++; const ind = both ? indep / (rt.size + lt.size) : 0;
  const range = (h: Hand) => { const m = s.notes.filter(n => n.h === h).map(n => n.m); return m.length ? Math.max(...m) - Math.min(...m) : 0; }, key = Math.max(...s.measures.map(m => Math.abs(m.key)));
  const c: [number, string][] = [
    [Math.max(0, Math.max(R.rate, L.rate) - 1) * 0.55, 'velocidad'], [both ? 0.9 : 0, 'dos manos'], [ind * 1.5 * (L.rate > 1 ? 1 : 0.5), 'independencia'],
    [Math.max(0, Math.max(range('R'), range('L')) - 7) * 0.05, 'cambios de posición'], [(Math.max(R.poly, L.poly) - 1) * 0.6 + Math.max(0, R.poly - 1) * 0.5, 'acordes'],
    [(R.leap + L.leap) * 2.5, 'saltos'], [key * 0.22, 'alteraciones'], [Math.max(0, Math.max(R.span, L.span) - 9) * 0.18, 'manos abiertas'], [Math.min(0.8, s.measures.length / 120), 'duración'],
  ];
  const tot = c.reduce((a, x) => a + x[0], 0); return { level: Math.max(1, Math.min(10, Math.round((1 + tot * 0.95) * 10) / 10)), why: c.filter(x => x[0] > 0.5).sort((a, b) => b[0] - a[0]).slice(0, 3).map(x => x[1]) };
}
export const outOfRange = (s: Score, lo = 36, hi = 96) => s.notes.filter(n => n.m < lo || n.m > hi).length;

/** Divide la pieza en fragmentos de 2 a 4 compases, prefiriendo cortes en silencios o notas largas. */
export function fragments(s: Score, size = 4): [number, number][] {
  const out: [number, number][] = [], n = s.measures.length; let a = 0; if (s.measures[0] && s.measures[1] && s.measures[0].len < s.measures[1].len) size += 0;
  const cut = (b: number) => { const m = s.measures[b]; if (!m) return 0; let v = 0; const e = m.t + m.len; if (s.notes.some(x => x.t < e && x.t + x.d > e + 5)) v -= 2; const last = s.notes.filter(x => barAt(s, x.t) === b && x.h === 'R').pop(); if (last) v += Math.min(2, last.d / PPQ) * 0.5; else v += 1; return v; };
  while (a < n) {
    const extra = a === 0 && s.measures[1] && s.measures[0].len < s.measures[1].len ? 1 : 0, left = n - a; let take = Math.min(left, size + extra);
    if (left > take && size >= 4) { const o = [size + extra, size + extra - 1, size + extra - 2].filter(k => k >= 2 && left - k !== 1); let b = -1e9; for (const k of o) { const v = cut(a + k - 1) + (k === size + extra ? 1.2 : k === size + extra - 2 ? 0.4 : 0); if (v > b) { b = v; take = k; } } }
    if (left - take === 1) take = left <= size + 1 + extra ? left : take; out.push([a, a + take - 1]); a += take;
  }
  return out.filter(([x, y]) => s.notes.some(q => q.t >= s.measures[x].t && q.t < s.measures[y].t + s.measures[y].len));
}
/** Dificultad relativa de cada fragmento, para decidir dónde poner el esfuerzo. */
export const fragmentLoad = (s: Score, f: [number, number]) => { const a = s.measures[f[0]].t, e = s.measures[f[1]], ns = s.notes.filter(n => n.t >= a && n.t < e.t + e.len); return ns.length / ((e.t + e.len - a) / PPQ) + new Set(ns.map(n => n.m)).size * 0.05; };
