import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { Hand, Note, Score, isBlack, noteName, Naming, barAt } from '../core/score/model';
import type { NoteState } from '../core/matcher/practice'; import { screenKey } from '../input/hub';

export interface Geo { lo: number; hi: number; x: (m: number) => number; w: (m: number) => number; whites: number }
/** Posiciones de teclas en 0..1 del ancho. */
export function geometry(lo: number, hi: number): Geo {
  while (isBlack(lo)) lo--; while (isBlack(hi)) hi++; let n = 0; const xs = new Map<number, number>(); for (let m = lo; m <= hi; m++) if (!isBlack(m)) xs.set(m, n++);
  const W = 1 / n, off: Record<number, number> = { 1: -0.42, 3: -0.2, 6: -0.45, 8: -0.31, 10: -0.18 };
  return { lo, hi, whites: n, w: m => (isBlack(m) ? W * 0.62 : W), x: m => (isBlack(m) ? (xs.get(m - 1) ?? n - 1) * W + W * (1 + off[((m % 12) + 12) % 12]) : (xs.get(m) ?? 0) * W) };
}
export const range = (keys: 61 | 76 | 88): [number, number] => (keys === 88 ? [21, 108] : keys === 76 ? [28, 103] : [36, 96]);
/** En pantallas estrechas enseña solo la zona que se usa. */
export function fitGeo(notes: Note[], keys: 61 | 76 | 88, width: number): Geo {
  const [lo, hi] = range(keys); const full = geometry(lo, hi); if (width / full.whites >= 19 || !notes.length) { const mn = Math.min(lo, ...notes.map(n => n.m)), mx = Math.max(hi, ...notes.map(n => n.m)); return geometry(mn, mx); }
  let a = Math.min(...notes.map(n => n.m)) - 1, b = Math.max(...notes.map(n => n.m)) + 1; while (b - a < 14) { a -= 1; b += 1; } return geometry(Math.floor(a / 12) * 12 + ([0, 5].filter(x => x <= ((a % 12) + 12) % 12).pop() ?? 0), b);
}
const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
export const palette = () => ({ md: css('--md'), mi: css('--mi'), ok: css('--bien'), bad: css('--mal'), doubt: css('--duda'), line: css('--linea'), ink: css('--tinta'), gris: css('--gris'), paper: css('--papel'), white: css('--tecla'), black: css('--negra') });
function fit(c: HTMLCanvasElement) { const d = Math.min(3, devicePixelRatio || 1), w = c.clientWidth, h = c.clientHeight; if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); } const g = c.getContext('2d')!; g.setTransform(d, 0, 0, d, 0, 0); return { g, w, h }; }

export interface KeyMark { midi: number; color: 'md' | 'mi' | 'ok' | 'bad' | 'doubt' | 'gris'; label?: string; soft?: boolean }
export interface KeyboardHandle { draw(marks: KeyMark[]): void }
export const Keyboard = forwardRef<KeyboardHandle, { geo: Geo; names?: Naming | 'c' | null; marks?: KeyMark[]; onKey?: (m: number, down: boolean) => void; height?: number; silent?: boolean }>(function Keyboard({ geo, names = 'c', marks, onKey, height, silent }, ref) {
  const cv = useRef<HTMLCanvasElement>(null), last = useRef<KeyMark[]>([]), down = useRef(new Map<number, number>()), sig = useRef('');
  const paint = (mk: KeyMark[], force = false) => {
    const c = cv.current; if (!c) return; const s = JSON.stringify(mk) + [...down.current.values()].join() + c.clientWidth + 'x' + c.clientHeight; if (!force && s === sig.current) return; sig.current = s; last.current = mk;
    const { g, w, h } = fit(c), P = palette(), on = new Map(mk.map(k => [k.midi, k])), held = new Set(down.current.values()); g.clearRect(0, 0, w, h);
    const label = (m: number, x: number, kw: number, y: number, t: string, col: string, size: number) => { g.fillStyle = col; g.font = `${size}px 'Atkinson Hyperlegible', sans-serif`; g.textAlign = 'center'; g.fillText(t, x + kw / 2, y, kw * 1.25); void m; };
    for (const pass of [false, true]) for (let m = geo.lo; m <= geo.hi; m++) {
      if (isBlack(m) !== pass) continue; const x = geo.x(m) * w, kw = geo.w(m) * w, kh = pass ? h * 0.62 : h, k = on.get(m); g.beginPath(); g.roundRect(x + (pass ? 0 : 0.5), -4, kw - (pass ? 0 : 1), kh + 2, pass ? 3 : 4); g.fillStyle = pass ? P.black : P.white; g.fill(); if (!pass) { g.strokeStyle = '#8a99a3'; g.lineWidth = 1; g.stroke(); }
      if (k || held.has(m)) { g.globalAlpha = k?.soft ? 0.35 : 1; g.fillStyle = k ? P[k.color] : P.gris; g.fill(); g.globalAlpha = 1; }
      const size = Math.min(17, Math.max(10, kw * 0.5)); if (k?.label) label(m, x, kw, kh - 9, k.label, k.soft ? '#17212a' : pass ? '#fff' : '#fff', Math.min(20, size + 3));
      else if (!pass && names) { const t = names === 'c' ? (m % 12 === 0 ? 'Do' + (m / 12 - 1) : '') : noteName(m, names); if (t && kw > 13) label(m, x, kw, kh - 9, t, k && !k.soft ? '#fff' : '#55646f', size * (names === 'c' ? 0.8 : 0.9)); }
    }
  };
  useImperativeHandle(ref, () => ({ draw: m => paint(m) }), [geo, names]);
  useEffect(() => { paint(marks ?? last.current, true); const o = new ResizeObserver(() => paint(last.current, true)); o.observe(cv.current!); return () => o.disconnect(); }, [geo, names, marks]);
  const at = (e: React.PointerEvent) => { const r = cv.current!.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height; if (y < 0.62) for (let m = geo.lo; m <= geo.hi; m++) if (isBlack(m) && x >= geo.x(m) && x < geo.x(m) + geo.w(m)) return m; for (let m = geo.lo; m <= geo.hi; m++) if (!isBlack(m) && x >= geo.x(m) && x < geo.x(m) + geo.w(m)) return m; return -1; };
  const set = (id: number, m: number) => { const p = down.current.get(id); if (p === m) return; if (p !== undefined) { down.current.delete(id); if (!silent) screenKey(p, false); onKey?.(p, false); } if (m >= 0) { down.current.set(id, m); if (!silent) screenKey(m, true); onKey?.(m, true); } paint(last.current, true); };
  return <div className={'teclado' + (height ? '' : ' fijo')} style={height ? { height } : undefined}><canvas ref={cv} role="img" aria-label="Teclado" onPointerDown={e => { e.preventDefault(); (e.target as Element).setPointerCapture?.(e.pointerId); set(e.pointerId, at(e)); }} onPointerMove={e => { if (down.current.has(e.pointerId)) set(e.pointerId, at(e)); }} onPointerUp={e => set(e.pointerId, -1)} onPointerCancel={e => set(e.pointerId, -1)} onContextMenu={e => e.preventDefault()} /></div>;
});

export interface FallHandle { draw(tick: number, status: Map<number, NoteState>, current: Set<number>, hidden?: Set<number>): void }
export const Fall = forwardRef<FallHandle, { score: Score; geo: Geo; hands: 'both' | Hand; names: Naming | null; fingers: boolean; ahead?: number; onNote?: (n: Note) => void }>(function Fall({ score, geo, hands, names, fingers, ahead = 480 * 5, onNote }, ref) {
  const cv = useRef<HTMLCanvasElement>(null), notes = useMemo(() => score.notes.filter(n => hands === 'both' || n.h === hands), [score, hands]), pal = useRef(palette()), hit = useRef<{ n: Note; x: number; y: number; w: number; h: number }[]>([]);
  useEffect(() => { pal.current = palette(); });
  const imp = { draw(tick: number, status: Map<number, NoteState>, current: Set<number>, hidden?: Set<number>) {
    const c = cv.current; if (!c) return; const { g, w, h } = fit(c), P = pal.current, py = h / ahead; g.clearRect(0, 0, w, h);
    g.lineWidth = 1; for (let m = geo.lo; m <= geo.hi; m++) if (m % 12 === 0 || m % 12 === 5) { g.strokeStyle = P.line; g.globalAlpha = m % 12 ? 0.45 : 1; g.beginPath(); g.moveTo(geo.x(m) * w, 0); g.lineTo(geo.x(m) * w, h); g.stroke(); } g.globalAlpha = 1;
    for (let b = barAt(score, Math.max(0, tick)); b < score.measures.length; b++) { const y = h - (score.measures[b].t - tick) * py; if (y < 0) break; g.strokeStyle = P.line; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    hit.current = [];
    for (const n of notes) {
      if (n.t > tick + ahead) break; if (n.t + n.d < tick - 40 || hidden?.has(n.id)) continue; const s = status.get(n.id), x = geo.x(n.m) * w, kw = geo.w(n.m) * w, y1 = h - (n.t - tick) * py, y0 = h - (n.t + n.d - tick) * py + 3, hh = Math.max(10, y1 - y0);
      g.fillStyle = s === 'ok' ? P.ok : s === 'fail' || s === 'miss' ? P.bad : s === 'doubt' ? P.doubt : n.h === 'R' ? P.md : P.mi; g.beginPath(); g.roundRect(x + 1.5, y1 - hh, kw - 3, hh, Math.min(5, kw / 4)); g.fill(); if (isBlack(n.m)) { g.fillStyle = 'rgb(0 0 0 / .22)'; g.fill(); }
      if (current.has(n.id) && s !== 'ok') { g.strokeStyle = P.ink; g.lineWidth = 2.5; g.stroke(); } hit.current.push({ n, x, y: y1 - hh, w: kw, h: hh });
      const t = fingers && n.f ? String(n.f) : names ? noteName(n.m, names, 0, n.sp) : ''; if (t && hh > 15) { g.fillStyle = document.documentElement.dataset.tema === 'oscuro' ? '#0f171c' : '#fff'; g.font = `${Math.min(18, Math.max(9.5, kw * 0.5))}px 'Atkinson Hyperlegible', sans-serif`; g.textAlign = 'center'; g.fillText(t, x + kw / 2, y1 - 6, kw - 2); }
    }
  } };
  useImperativeHandle(ref, () => imp, [notes, geo, names, fingers, ahead]);
  return <canvas ref={cv} role="img" aria-label="Notas que caen hacia el teclado" onClick={e => { if (!onNote) return; const r = cv.current!.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, f = hit.current.find(q => x >= q.x - 3 && x <= q.x + q.w + 3 && y >= q.y - 4 && y <= q.y + q.h + 4); if (f) onNote(f.n); }} />;
});
