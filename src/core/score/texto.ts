import { Hand, Note, PPQ, Score, sortNotes } from './model';
/**
 * Notación de texto para las piezas propias. Ejemplo: "E4:q E F G | G F E D | [C3 E G]:w"
 * Duraciones: w h q e s (con . puntillo, t tresillo). Octava y duración se heredan. "-" silencio. "/3" dedo. "~" liga con la siguiente igual.
 */
const D: Record<string, number> = { w: 4 * PPQ, h: 2 * PPQ, q: PPQ, e: PPQ / 2, s: PPQ / 4 };
const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export interface TextPiece { title: string; composer?: string; key?: number; time?: [number, number]; bpm?: number; pickup?: number; R?: string; L?: string }
export function parseLine(src: string, h: Hand, bar: number, pickup: number, where: string): { notes: Note[]; end: number } {
  const notes: Note[] = []; let t = 0, oct = h === 'R' ? 4 : 3, dur = PPQ, b = 0; const bars = src.split('|');
  let tied: Note | null = null;
  bars.forEach((txt, bi) => {
    const start = t, len = bi === 0 && pickup ? pickup : bar;
    for (const tk of txt.trim().match(/\[[^\]]*\]\S*|\S+/g) ?? []) {
      const dm = tk.match(/:([whqes])(\.?)(t?)/); if (dm) dur = (D[dm[1]] * (dm[2] ? 1.5 : 1) * (dm[3] ? 2 : 3)) / 3;
      const fall = [...tk.matchAll(/([A-G])([#b]*)(\d?)(?:\/(\d))?/g)];
      if (tk[0] !== '-' && !fall.length) throw new Error(`${where}: no entiendo «${tk}»`);
      if (tk[0] !== '-') for (const f of fall) {
        if (f[3]) oct = +f[3]; const alt = [...f[2]].reduce((a, c) => a + (c === '#' ? 1 : -1), 0), m = 12 * (oct + 1) + PC[f[1]] + alt;
        if (tied && tied.m === m) { tied.d += dur; if (!tk.includes('~')) tied = null; continue; }
        const n: Note = { id: 0, t, d: dur, m, h, sp: f[1] + f[2], f: f[4] ? +f[4] : undefined }; notes.push(n); if (tk.includes('~')) tied = n;
      }
      t += dur;
    }
    if (txt.trim() && Math.abs(t - start - len) > 0.5) throw new Error(`${where}: compás ${bi + 1} dura ${(t - start) / PPQ} y debería durar ${len / PPQ}`);
    if (txt.trim()) b++;
  });
  return { notes, end: t };
}
export function textScore(p: TextPiece): Score {
  const [num, den] = p.time ?? [4, 4], bar = (num * 4 * PPQ) / den, pk = (p.pickup ?? 0) * PPQ, r = parseLine(p.R ?? '', 'R', bar, pk, p.title + ' (derecha)'), l = parseLine(p.L ?? '', 'L', bar, pk, p.title + ' (izquierda)');
  if (p.R && p.L && r.end !== l.end) throw new Error(`${p.title}: las manos no duran lo mismo (${r.end / PPQ} y ${l.end / PPQ})`);
  const end = Math.max(r.end, l.end), ms: Score['measures'] = []; let t = 0; while (t < end) { const len: number = !ms.length && pk ? pk : bar; ms.push({ t, len, num, den, key: p.key ?? 0 }); t += len; }
  return { title: p.title, composer: p.composer, notes: sortNotes([...r.notes, ...l.notes]), measures: ms, tempos: [{ t: 0, bpm: p.bpm ?? 80 }] };
}
