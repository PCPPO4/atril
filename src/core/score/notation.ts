import { Measure, Note, PPQ, beatLen } from './model';
/** Traduce ticks a figuras escribibles. Sin dependencia del dibujo. */
export interface Fig { t: number; d: number; dur: string; dots: number; tuplet?: number; rest: boolean; notes: Note[]; tieNext: boolean }   // tuplet = índice de grupo de tresillo
const VALS: [number, string, number][] = [[4, 'w', 0], [3, 'h', 1], [2, 'h', 0], [1.5, 'q', 1], [1, 'q', 0], [0.75, '8', 1], [0.5, '8', 0], [0.375, '16', 1], [0.25, '16', 0], [0.125, '32', 0]];
const V = VALS.map(([b, d, k]) => [b * PPQ, d, k] as [number, string, number]);
const exact = (d: number) => V.find(v => Math.abs(v[0] - d) < 2);
/** Parte un tramo recto en figuras respetando los tiempos del compás. */
function straight(t: number, d: number, m: Measure): [number, string, number][] {
  const out: [number, string, number][] = [], beat = beatLen(m); let p = t - m.t, left = d;
  if (p === 0 && Math.abs(left - m.len) < 2 && exact(left)) return [exact(left)!];
  while (left > 1) {
    const off = p % beat, toBeat = beat - off, ex = exact(left); let lim = left;
    if (off > 1) { const sync = ex && ex[2] === 0 && left <= beat * 1.01 && Math.abs(off - beat / 2) < 2 && Math.floor(p / (2 * beat)) === Math.floor((p + left - 1) / (2 * beat)); lim = sync || left <= toBeat ? left : toBeat; }
    else if (m.den === 8 && beat > PPQ) lim = left < beat ? left : Math.floor(left / beat) * beat || left;
    let v = V.find(x => x[0] <= lim + 1); if (off <= 1 && m.den !== 8 && v && v[2] === 1 && v[0] > beat && p % (2 * beat) !== 0 && v[0] > 2 * beat - 1) v = V.find(x => x[0] <= beat + 1);
    if (!v) break; out.push(v); left -= v[0]; p += v[0];
  }
  return out;
}
/** Una voz: lista de acordes sin solapes -> figuras con silencios. */
export function figures(notes: Note[], m: Measure, fillRests = true): Fig[] {
  const beat = m.den === 8 && beatLen(m) > PPQ ? beatLen(m) : PPQ, groups = new Map<number, Note[]>(); const end = m.t + m.len;
  for (const n of notes) { const t = Math.max(n.t, m.t); if (n.t + n.d <= m.t || n.t >= end) continue; const g = groups.get(t); if (g) g.push(n); else groups.set(t, [n]); }
  const ts = [...groups.keys()].sort((a, b) => a - b), ev: { t: number; e: number; notes: Note[]; rest: boolean }[] = []; let p = m.t;
  ts.forEach((t, i) => {
    const g = groups.get(t)!, nx = ts[i + 1] ?? end; let e = Math.min(nx, Math.max(...g.map(n => n.t + n.d)), end);
    if (nx - e < PPQ / 2 && nx - e > 0 && (nx - t) <= PPQ * 4 && exact(nx - t)) e = nx;               // un staccato se escribe con su figura completa
    if (e - t < PPQ / 8) e = Math.min(nx, t + PPQ / 8); if (t > p) ev.push({ t: p, e: t, notes: [], rest: true }); ev.push({ t, e, notes: g, rest: false }); p = e;
  });
  if (p < end - 1) ev.push({ t: p, e: end, notes: [], rest: true });
  // tiempos con división ternaria
  const trip = new Set<number>(); if (m.den !== 8 || beat === PPQ) for (const x of ev) for (const q of [x.t, x.e]) { const r = (q - m.t) % (PPQ / 8); if (r > 2 && r < PPQ / 8 - 2) trip.add(Math.floor((q - m.t) / PPQ)); }
  const out: Fig[] = [];
  const put = (t: number, d: number, val: [number, string, number], x: (typeof ev)[0], tup?: number) => out.push({ t, d, dur: val[1], dots: val[2], rest: x.rest, notes: x.notes, tuplet: tup, tieNext: !x.rest && t + d < x.e - 1 });
  for (const x of ev) {
    let t = x.t; while (t < x.e - 1) {
      const b = Math.floor((t - m.t + 1) / PPQ), be = m.t + (b + 1) * PPQ;
      if (trip.has(b)) { const e = Math.min(x.e, be); let left = (e - t) * 1.5; while (left > 1) { const v = V.find(z => z[0] <= left + 2 && z[2] === 0) ?? V[V.length - 1]; const d = v[0] / 1.5; put(t, d, v, x, b); t += d; left -= v[0]; } t = Math.round(e); }
      else { let e = x.e; for (let k = b + 1; m.t + k * PPQ < x.e; k++) if (trip.has(k)) { e = m.t + k * PPQ; break; } const vs = straight(t, e - t, m); if (!vs.length) { t = e; continue; } for (const v of vs) { put(t, v[0], v, x); t += v[0]; } if (Math.abs(t - e) > 1) t = e; }
    }
  }
  return fillRests ? out : out.filter(f => !f.rest);
}
/** Separa un pentagrama en una o dos voces según haya notas mantenidas bajo (o sobre) otras. */
export function voices(notes: Note[], m: Measure): Note[][] {
  const inb = notes.filter(n => n.t < m.t + m.len && n.t + n.d > m.t); if (inb.length < 2) return [inb]; const ts = [...new Set(inb.map(n => Math.max(n.t, m.t)))].sort((a, b) => a - b);
  const held = inb.filter(n => { const t = Math.max(n.t, m.t), nx = ts.find(x => x > t + 1); return nx !== undefined && Math.min(n.t + n.d, m.t + m.len) > nx + PPQ / 4; });
  if (!held.length) return [inb]; const h = new Set(held), mov = inb.filter(n => !h.has(n)); if (!mov.length) return [inb];
  const av = (l: Note[]) => l.reduce((a, n) => a + n.m, 0) / l.length; return av(held) > av(mov) ? [held, mov] : [mov, held];
}
/** Clave de un pentagrama en un tramo, por la altura mediana. */
export function clefFor(notes: Note[], hand: 'R' | 'L'): 'treble' | 'bass' { if (!notes.length) return hand === 'R' ? 'treble' : 'bass'; const m = notes.map(n => n.m).sort((a, b) => a - b)[notes.length >> 1]; return hand === 'R' ? (m < 53 ? 'bass' : 'treble') : m > 66 ? 'treble' : 'bass'; }
