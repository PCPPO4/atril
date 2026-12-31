import { Hand, Note, PPQ, Score, makeMeasures, sortNotes, Naming, noteName } from './model';
export interface Chord { root: number; q: string; bass?: number; name: string }
export const QUALITY: Record<string, [number[], string, string]> = { '': [[0, 4, 7], 'mayor', ''], m: [[0, 3, 7], 'menor', 'm'], '7': [[0, 4, 7, 10], 'séptima', '7'], maj7: [[0, 4, 7, 11], 'séptima mayor', 'maj7'], m7: [[0, 3, 7, 10], 'menor con séptima', 'm7'], dim: [[0, 3, 6], 'disminuido', 'dim'], sus4: [[0, 5, 7], 'suspendido de cuarta', 'sus4'], sus2: [[0, 2, 7], 'suspendido de segunda', 'sus2'], aug: [[0, 4, 8], 'aumentado', 'aug'], '6': [[0, 4, 7, 9], 'con sexta', '6'], add9: [[0, 4, 7, 14], 'con novena', 'add9'], m7b5: [[0, 3, 6, 10], 'semidisminuido', 'm7♭5'] };
const R: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11, do: 0, re: 2, mi: 4, fa: 5, sol: 7, la: 9, si: 11 };
const root = (s: string): [number, string] | null => { const m = s.match(/^(sol|do|re|mi|fa|la|si|[a-g])([#♯b♭]*)/i); if (!m) return null; let r = R[m[1].toLowerCase()]; for (const c of m[2]) r += c === '#' || c === '♯' ? 1 : -1; return [((r % 12) + 12) % 12, s.slice(m[0].length)]; };
/** Lee cifrado americano o español: Am, F#m7, Lam, Sol7, C/E. */
export function parseChord(s: string): Chord | null {
  const [h, b] = s.trim().split('/'), r = root(h); if (!r) return null; let q = r[1].replace(/♭/g, 'b').replace(/♯/g, '#').replace(/^(M7|Maj7|MAJ7|Δ7?)$/, 'maj7').replace(/^(min7|mi7|-7)$/, 'm7').replace(/^(min|mi|-)$/, 'm').replace(/^(maj|M)$/, '').replace(/^(°|o|dis)$/, 'dim').replace(/^\+$/, 'aug').replace(/^(sus)$/, 'sus4').replace(/^(add2)$/, 'add9').replace(/^(ø7?|m7b5)$/, 'm7b5');
  if (!(q in QUALITY)) { const k = Object.keys(QUALITY).filter(x => x && q.startsWith(x)).sort((a, c) => c.length - a.length)[0]; if (k === undefined) return null; q = k; } const br = b ? root(b) : null; if (b && !br) return null; return { root: r[0], q, bass: br?.[0], name: s.trim() };
}
export const chordName = (c: { root: number; q: string }, naming: Naming = 'es') => noteName(c.root, naming, [1, 3, 8, 10].includes(c.root) ? -4 : 1) + QUALITY[c.q][2];
export const chordNotes = (c: { root: number; q: string }, base = 48, inv = 0): number[] => { const iv = [...QUALITY[c.q][0]]; for (let i = 0; i < inv; i++) iv.push(iv.shift()! + 12); let b = base + c.root; const l = iv.map(i => b + i); while (l[0] - base >= 12) for (let i = 0; i < l.length; i++) l[i] -= 12; return l; };
/** Posición más cercana a la anterior: así se mueve menos la mano. */
export function voiceLead(c: Chord, prev: number[] | null, lo = 55, hi = 76): number[] { let best: number[] = [], bs = 1e9; const n = Math.min(3, QUALITY[c.q][0].length); for (let o = 36; o <= 72; o += 12) for (let i = 0; i < n; i++) { const v = chordNotes({ root: c.root, q: c.q }, o, i).slice(0, 4); const x = v.length > 3 && c.q !== 'm7b5' ? v.filter(m => (m - c.root) % 12 !== 7) : v; if (x[0] < lo || x[x.length - 1] > hi) continue; const s = prev ? x.reduce((a, m, k) => a + Math.abs(m - (prev[k] ?? prev[prev.length - 1])), 0) : Math.abs(x[0] - 60); if (s < bs) { bs = s; best = x; } } return best.length ? best : chordNotes(c, 60); }
export type Pattern = 'bloque' | 'pulso' | 'roto' | 'balada' | 'pop' | 'vals' | 'blues';
export const PATTERNS: [Pattern, string, string][] = [['bloque', 'En bloque', 'Un acorde por compás, bajo en la izquierda'], ['pulso', 'A negras', 'El acorde marca cada tiempo'], ['roto', 'Arpegio', 'La izquierda reparte las notas en corcheas'], ['balada', 'Balada', 'Bajo y quinta, acorde en los tiempos 2 y 4'], ['pop', 'Pop', 'Bajo sincopado y acorde a negras'], ['vals', 'Vals', 'Bajo y dos acordes, en tres por cuatro'], ['blues', 'Blues', 'Quinta y sexta alternando en la izquierda']];
export interface Bar { chords: Chord[] }
export function parseProgression(t: string): { bars: Bar[]; errors: string[] } { const errors: string[] = [], bars: Bar[] = []; for (const b of t.replace(/\n/g, ' | ').split('|')) { const tk = b.trim().split(/[\s,–-]+(?![0-9])/).filter(Boolean); if (!tk.length) continue; if (tk.length > 4 || !t.includes('|')) for (const x of tk) { const c = parseChord(x); if (c) bars.push({ chords: [c] }); else errors.push(x); } else { const cs = tk.map(x => { const c = parseChord(x); if (!c) errors.push(x); return c; }).filter(Boolean) as Chord[]; if (cs.length) bars.push({ chords: cs }); } } return { bars, errors }; }
export function chordsToScore(bars: Bar[], pat: Pattern, bpm = 80, title = 'Acordes', times = 1): Score {
  const three = pat === 'vals', beats = three ? 3 : 4, notes: Note[] = []; const add = (t: number, d: number, m: number, h: Hand) => notes.push({ id: 0, t, d, m, h }); let prev: number[] | null = null, t = 0;
  for (let k = 0; k < times; k++) for (const b of bars) {
    const n = Math.min(b.chords.length, beats), each = n === 3 && !three ? [2, 1, 1] : Array(n).fill(beats / n); let p = t;
    b.chords.slice(0, n).forEach((c, i) => {
      const nb = Math.max(1, Math.floor(each[i])), len = nb * PPQ, v = voiceLead(c, prev); prev = v; let bass = 36 + (c.bass ?? c.root); if (bass < 40) bass += 12; const fifth = bass + (QUALITY[c.q][0][2] ?? 7), th = bass + QUALITY[c.q][0][1], E = PPQ / 2;
      if (pat === 'bloque') { add(p, len, bass, 'L'); v.forEach(m => add(p, len, m, 'R')); }
      else if (pat === 'pulso') { add(p, len, bass, 'L'); for (let q = 0; q < nb; q++) v.forEach(m => add(p + q * PPQ, PPQ, m, 'R')); }
      else if (pat === 'roto') { const s = [bass, fifth, bass + 12, fifth, th + 12, fifth, bass + 12, fifth]; for (let q = 0; q < nb * 2; q++) add(p + q * E, E, s[q % 8], 'L'); v.forEach(m => add(p, len, m, 'R')); }
      else if (pat === 'balada') { for (let q = 0; q < nb; q++) { if (q % 2 === 0) add(p + q * PPQ, Math.min(2, nb - q) * PPQ, q % 4 ? fifth : bass, 'L'); if (q % 2) v.forEach(m => add(p + q * PPQ, PPQ, m, 'R')); } if (nb === 1) v.forEach(m => add(p, PPQ, m, 'R')); }
      else if (pat === 'pop') { for (let q = 0; q < nb; q++) v.forEach(m => add(p + q * PPQ, PPQ, m, 'R')); if (nb >= 4) { add(p, 1.5 * PPQ, bass, 'L'); add(p + 1.5 * PPQ, E, bass, 'L'); add(p + 2 * PPQ, 2 * PPQ, bass, 'L'); } else add(p, len, bass, 'L'); }
      else if (pat === 'vals') { add(p, PPQ, bass, 'L'); for (let q = 1; q < nb; q++) v.forEach(m => add(p + q * PPQ, PPQ, m, 'R')); }
      else { for (let q = 0; q < nb; q++) { add(p + q * PPQ, PPQ, bass, 'L'); add(p + q * PPQ, PPQ, bass + (q % 2 ? 9 : 7), 'L'); } v.forEach(m => add(p, len, m, 'R')); }
      p += each[i] * PPQ;
    }); t += beats * PPQ;
  }
  const flat = bars.flatMap(b => b.chords).some(c => [10, 3, 8, 1].includes(c.root)); return { title, notes: sortNotes(notes), measures: makeMeasures(t, [{ t: 0, num: beats, den: 4 }], [{ t: 0, key: flat ? -2 : 0 }]), tempos: [{ t: 0, bpm }] };
}
