import { Hand, Note, PPQ, Score, makeMeasures, sortNotes, Tempo } from './model';
import { quantize, looseness } from './quantize';

export interface RawTrack { name: string; channel: number; program: number; notes: { t: number; d: number; m: number; v: number }[] }
export interface RawMidi { tracks: RawTrack[]; tempos: Tempo[]; sigs: { t: number; num: number; den: number }[]; keys: { t: number; key: number }[] }

export function parseMidi(buf: Uint8Array): RawMidi {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength); let p = 0;
  const str = (n: number) => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(buf[p++]); return s; };
  if (str(4) !== 'MThd') throw new Error('El archivo no es un MIDI válido.');
  const hl = dv.getUint32(p); p += 4; const ntr = dv.getUint16(p + 2), div = dv.getUint16(p + 4); p += hl;
  if (div & 0x8000) throw new Error('Este MIDI usa código de tiempo de vídeo y no contiene compases.');
  const k = PPQ / div, out: RawMidi = { tracks: [], tempos: [], sigs: [], keys: [] };
  for (let tr = 0; tr < ntr && p + 8 <= buf.length; tr++) {
    const id = str(4), len = dv.getUint32(p); p += 4; const end = Math.min(buf.length, p + len);
    if (id !== 'MTrk') { p = end; continue; }
    let t = 0, status = 0, name = ''; const chans = new Map<number, RawTrack>(), on = new Map<number, { t: number; v: number }[]>(), prog = new Map<number, number>();
    const vlq = () => { let v = 0, b; do { b = buf[p++]; v = (v << 7) | (b & 127); } while (b & 128 && p < end); return v; };
    const close = (ch: number, m: number, at: number) => {
      const s = on.get(ch * 128 + m)?.shift(); if (!s) return;
      let c = chans.get(ch); if (!c) chans.set(ch, (c = { name: '', channel: ch, program: 0, notes: [] }));
      c.notes.push({ t: s.t * k, d: Math.max(1, (at - s.t) * k), m, v: s.v });
    };
    while (p < end) {
      t += vlq(); let b = buf[p];
      if (b & 128) { p++; if (b < 0xf0) status = b; } else b = status;
      const ch = b & 15, ty = b >> 4;
      if (b === 0xff) {
        const mt = buf[p++], l = vlq(), q = p; p += l;
        if (mt === 3 && !name) name = new TextDecoder('utf-8').decode(buf.subarray(q, q + l)).trim();
        else if (mt === 0x51) out.tempos.push({ t: t * k, bpm: 60e6 / ((buf[q] << 16) | (buf[q + 1] << 8) | buf[q + 2]) });
        else if (mt === 0x58) out.sigs.push({ t: t * k, num: buf[q] || 4, den: 2 ** buf[q + 1] });
        else if (mt === 0x59) out.keys.push({ t: t * k, key: (buf[q] << 24) >> 24 });
        else if (mt === 0x2f) break;
      } else if (b === 0xf0 || b === 0xf7) { const l = vlq(); p += l; }
      else if (ty === 9 && buf[p + 1] > 0) { const key = ch * 128 + buf[p]; if (!on.has(key)) on.set(key, []); on.get(key)!.push({ t, v: buf[p + 1] / 127 }); p += 2; }
      else if (ty === 8 || ty === 9) { close(ch, buf[p], t); p += 2; }
      else if (ty === 0xc) { prog.set(ch, buf[p]); p += 1; } else if (ty === 0xd) p += 1; else p += 2;
    }
    for (const [key, l] of on) while (l.length) close(key >> 7, key & 127, t);
    for (const c of chans.values()) { c.name = name; c.program = prog.get(c.channel) ?? 0; if (c.notes.length) out.tracks.push(c); }
    p = end;
  }
  if (!out.tracks.length) throw new Error('El MIDI no contiene notas.');
  return out;
}

export type Assign = Hand | 'auto' | 'x';
const avg = (t: RawTrack) => t.notes.reduce((s, n) => s + n.m, 0) / t.notes.length;
/** Propuesta inicial de qué pista va a cada mano. */
export function guessAssign(r: RawMidi): Assign[] {
  const n = r.tracks.length, pian = r.tracks.map(t => t.channel !== 9 && t.program < 8);
  const byName = r.tracks.map(t => /\b(rh|right|derecha|upper|treble|md\b|sup)/i.test(t.name) ? 'R' : /\b(lh|left|izquierda|lower|bass|mi\b|inf)/i.test(t.name) ? 'L' : null);
  let use = r.tracks.map((_, i) => i).filter(i => pian[i]); if (!use.length) use = r.tracks.map((_, i) => i).filter(i => r.tracks[i].channel !== 9);
  const res: Assign[] = Array(n).fill('x');
  if (use.length === 1) { res[use[0]] = 'auto'; return res; }
  if (use.some(i => byName[i] === 'R') && use.some(i => byName[i] === 'L')) { for (const i of use) res[i] = byName[i] ?? (avg(r.tracks[i]) >= 60 ? 'R' : 'L'); return res; }
  if (use.length === 2) { const [a, b] = use, hi = avg(r.tracks[a]) >= avg(r.tracks[b]) ? a : b; res[hi] = 'R'; res[hi === a ? b : a] = 'L'; return res; }
  if (use.length <= 6 && n === use.length) { const m = use.reduce((s, i) => s + avg(r.tracks[i]), 0) / use.length; for (const i of use) res[i] = avg(r.tracks[i]) >= m ? 'R' : 'L'; return res; }
  for (const i of use) res[i] = 'auto'; return res;
}
/** Reparto automático de manos: camino óptimo del punto de corte. */
export function splitHands(notes: { t: number; d: number; m: number }[]): Hand[] {
  const ord = notes.map((_, i) => i).sort((a, b) => notes[a].t - notes[b].t), groups: number[][] = [];
  for (const i of ord) { const g = groups[groups.length - 1]; if (g && notes[i].t - notes[g[0]].t < 20) g.push(i); else groups.push([i]); }
  const S = Array.from({ length: 21 }, (_, i) => 48 + i), back: Int8Array[] = []; let cost = S.map(s => Math.abs(s - 60) * 0.1);
  for (const g of groups) {
    const here = S.map(s => {
      const hi = g.map(i => notes[i].m).filter(m => m >= s), lo = g.map(i => notes[i].m).filter(m => m < s); let c = Math.abs(s - 60) * 0.12;
      for (const h of [hi, lo]) if (h.length) { const sp = Math.max(...h) - Math.min(...h); if (sp > 12) c += (sp - 12) * 2; if (h.length > 5) c += 20; }
      if (g.length > 1 && (!hi.length || !lo.length)) c += Math.max(...g.map(i => notes[i].m)) - Math.min(...g.map(i => notes[i].m)) > 9 ? 3 : 0;
      const near = Math.min(...g.map(i => Math.abs(notes[i].m - s + 0.5))); return c + (near < 2 ? 0.6 : 0);
    });
    const bk = new Int8Array(S.length), nc = S.map((_, j) => { let b = 1e9, bi = 0; for (let i = 0; i < S.length; i++) { const v = cost[i] + Math.abs(i - j) * 0.35; if (v < b) { b = v; bi = i; } } bk[j] = bi; return b + here[j]; });
    back.push(bk); cost = nc;
  }
  let j = cost.indexOf(Math.min(...cost)); const hands: Hand[] = Array(notes.length);
  for (let g = groups.length - 1; g >= 0; g--) { for (const i of groups[g]) hands[i] = notes[i].m >= S[j] ? 'R' : 'L'; j = back[g][j]; }
  return hands;
}
export function midiToScore(r: RawMidi, title: string, assign: Assign[] = guessAssign(r), o: { pickup?: number; composer?: string } = {}): Score {
  const notes: Note[] = [], auto: { t: number; d: number; m: number; v: number }[] = [];
  r.tracks.forEach((tr, i) => { const a = assign[i]; if (a === 'x') return; if (a === 'auto') auto.push(...tr.notes); else for (const n of tr.notes) notes.push({ id: 0, ...n, h: a }); });
  if (auto.length) { const h = splitHands(auto); auto.forEach((n, i) => notes.push({ id: 0, ...n, h: h[i] })); }
  if (!notes.length) throw new Error('No hay ninguna pista asignada a una mano.');
  const first = Math.min(...notes.map(n => n.t)), q = quantize(notes);
  let sigs = r.sigs.length ? r.sigs : [{ t: 0, num: 4, den: 4 }];
  // quita compases vacíos del principio
  const s0 = sigs[0], bar = (s0.num * PPQ * 4) / s0.den, cut = sigs.length === 1 || sigs[1].t > first ? Math.floor((first + 5) / bar) * bar : 0;
  const mv = <T extends { t: number }>(a: T[]) => a.map(x => ({ ...x, t: Math.max(0, x.t - cut) }));
  for (const n of q) n.t -= cut;
  sigs = mv(sigs); const end = q.reduce((e, n) => Math.max(e, n.t + n.d), 0);
  let tempos = mv(r.tempos).map(x => ({ t: Math.round(x.t), bpm: Math.round(Math.min(300, Math.max(20, x.bpm)) * 10) / 10 })).sort((a, b) => a.t - b.t);
  if (!tempos.length || tempos[0].t > 0) tempos.unshift({ t: 0, bpm: tempos[0]?.bpm ?? 100 });
  tempos = tempos.filter((x, i) => i === tempos.length - 1 || tempos[i + 1].t !== x.t).filter((x, i, a) => !i || a[i - 1].bpm !== x.bpm);
  return { title, composer: o.composer, notes: sortNotes(q), measures: makeMeasures(end, sigs, r.keys.length ? mv(r.keys) : [{ t: 0, key: guessKey(q) }], o.pickup), tempos };
}
export const isLoose = (r: RawMidi) => looseness(r.tracks.flatMap(t => t.notes.map(n => n.t))) > 0.35;
/** Tonalidad por perfiles de Krumhansl. */
export function guessKey(notes: { m: number; d: number }[]): number {
  const h = Array(12).fill(0); for (const n of notes) h[n.m % 12] += Math.min(n.d, PPQ * 2);
  const maj = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], min = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  const corr = (p: number[], r: number) => { const mh = h.reduce((a, b) => a + b, 0) / 12, mp = p.reduce((a, b) => a + b, 0) / 12; let a = 0, b = 0, c = 0; for (let i = 0; i < 12; i++) { const x = h[(i + r) % 12] - mh, y = p[i] - mp; a += x * y; b += x * x; c += y * y; } return a / Math.sqrt(b * c + 1e-9); };
  const fifths = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5]; let best = 0, bs = -2;
  for (let r = 0; r < 12; r++) { const a = corr(maj, r), b = corr(min, r); if (a > bs) { bs = a; best = fifths[r]; } if (b > bs) { bs = b; best = fifths[(r + 3) % 12]; } }
  return best;
}
/** Exporta a MIDI (para copias y pruebas). */
export function scoreToMidi(s: Score): Uint8Array {
  const vlq = (v: number) => { const b = [v & 127]; while ((v >>= 7)) b.unshift((v & 127) | 128); return b; }, chunk = (id: string, d: number[]) => [...id].map(c => c.charCodeAt(0)).concat([d.length >>> 24, (d.length >> 16) & 255, (d.length >> 8) & 255, d.length & 255], d);
  const enc = (ev: { t: number; b: number[]; o: number }[]) => { let l = 0; const d: number[] = []; for (const e of ev.sort((a, b) => a.t - b.t || a.o - b.o)) { d.push(...vlq(Math.round(e.t - l)), ...e.b); l = Math.round(e.t); } d.push(0, 0xff, 0x2f, 0); return d; };
  const meta: { t: number; b: number[]; o: number }[] = []; let ps = '', pk = 99;
  for (const x of s.tempos) { const u = Math.round(60e6 / x.bpm); meta.push({ t: x.t, o: 0, b: [0xff, 0x51, 3, u >> 16, (u >> 8) & 255, u & 255] }); }
  for (const m of s.measures) { const k = m.num + '/' + m.den; if (k !== ps) { ps = k; meta.push({ t: m.t, o: 0, b: [0xff, 0x58, 4, m.num, Math.log2(m.den), 24, 8] }); } if (m.key !== pk) { pk = m.key; meta.push({ t: m.t, o: 0, b: [0xff, 0x59, 2, m.key & 255, 0] }); } }
  const tr = (h: Hand, name: string) => { const e = s.notes.filter(n => n.h === h).flatMap((n, i) => [{ t: n.t, o: 1, b: [0x90, n.m, Math.round((n.v ?? 0.6) * 127)] }, { t: n.t + n.d, o: 0, b: [0x80, n.m, 0] }]); return enc([{ t: 0, o: -1, b: [0xff, 3, name.length, ...[...name].map(c => c.charCodeAt(0))] }, ...e]); };
  return Uint8Array.from([...chunk('MThd', [0, 1, 0, 3, PPQ >> 8, PPQ & 255]), ...chunk('MTrk', enc(meta)), ...chunk('MTrk', tr('R', 'RH')), ...chunk('MTrk', tr('L', 'LH'))]);
}
