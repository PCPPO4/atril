import { Hand, Note, Score, isBlack } from './model';
/** Digitación automática: programación dinámica sobre estiramientos y pasos de pulgar. Orientativa. */
const combos: Record<number, number[][]> = {}; const comb = (n: number): number[][] => (combos[n] ??= (() => { const r: number[][] = []; const go = (s: number, c: number[]) => { if (c.length === n) { r.push(c); return; } for (let i = s; i <= 5; i++) go(i + 1, [...c, i]); }; go(1, []); return r; })());
// distancia cómoda y máxima en semitonos entre dedos consecutivos (i<j)
const MAXR: Record<string, [number, number, number]> = { '12': [1, 5, 10], '13': [3, 7, 12], '14': [5, 9, 14], '15': [7, 11, 15], '23': [1, 3, 5], '24': [3, 5, 7], '25': [4, 7, 10], '34': [1, 2, 4], '35': [3, 5, 7], '45': [1, 2, 5] };
function pair(fa: number, ma: number, fb: number, mb: number): number {   // en coordenadas de mano derecha
  const d = mb - ma; if (fa === fb) return d === 0 ? 0 : 6 + Math.abs(d) * 0.6; if (d === 0) return 4;
  const up = d > 0, lo = Math.min(fa, fb), hi = Math.max(fa, fb), ad = Math.abs(d), natural = up === fb > fa;
  if (natural) { const [mn, co, mx] = MAXR[`${lo}${hi}`]; let c = ad < mn ? (mn - ad) * 1.2 : ad > co ? (ad - co) * 1.3 : 0; if (ad > mx) c += (ad - mx) * 4; c += Math.abs(ad - (hi - lo) * 1.75) * 0.22; return c; }
  if (lo === 1 && ad <= 4) { const crossOver = up ? fb === 1 : fa === 1; return (crossOver ? 1.9 : 6) + (hi === 5 ? 5 : hi === 2 ? 0.7 : hi === 4 ? 0.2 : 0) + ad * 0.25; }
  return 9 + ad;
}
export function fingerHand(notes: Note[], h: Hand): void {
  const st: Note[][] = []; for (const n of notes) { const l = st[st.length - 1]; if (l && l[0].t === n.t) l.push(n); else st.push([n]); }
  const pos = (m: number) => (h === 'R' ? m : -m), G = st.map(g => [...g].sort((a, b) => pos(a.m) - pos(b.m)).slice(0, 5));
  type S = { c: number; f: number[]; b: number }; let prev: S[] = []; const back: S[][] = [];
  G.forEach((g, i) => {
    const cur: S[] = comb(g.length).map(f => {
      let c = 0; f.forEach((x, k) => { const bl = isBlack(g[k].m); if (bl && x === 1) c += 1.1; if (bl && x === 5) c += 0.6; if (x === 4) c += 0.12; if (x === 5 && g.length === 1) c += 0.15; if (g[k].f && g[k].f !== x) c += 50; });
      for (let k = 1; k < f.length; k++) c += pair(f[k - 1], pos(g[k - 1].m), f[k], pos(g[k].m)) * 1.1;
      let bi = 0, bc = i ? 1e9 : 0; if (i) { const p = G[i - 1], far = g[0].t - p[0].t > 1400; prev.forEach((s, j) => { let t = 0, w = 0; p.forEach((a, ai) => g.forEach((b, bi2) => { t += pair(s.f[ai], pos(a.m), f[bi2], pos(b.m)); w++; })); const v = s.c + (t / w) * (far ? 0.4 : 1); if (v < bc) { bc = v; bi = j; } }); }
      return { c: c + bc, f, b: bi };
    });
    back.push(cur); prev = cur;
  });
  let j = prev.reduce((a, s, i) => (s.c < prev[a].c ? i : a), 0); for (let i = G.length - 1; i >= 0; i--) { const s = back[i][j]; G[i].forEach((n, k) => (n.f ??= s.f[k])); j = s.b; }
}
export function withFingering(s: Score): Score { const notes = s.notes.map(n => ({ ...n })); for (const h of ['R', 'L'] as Hand[]) { const l = notes.filter(n => n.h === h); if (l.length) fingerHand(l, h); } return { ...s, notes }; }
