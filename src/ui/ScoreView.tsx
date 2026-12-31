import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, forwardRef, memo } from 'react';
import { Accidental, Annotation, Barline, Beam, Dot, Formatter, Fraction, Renderer, Stave, StaveConnector, StaveNote, StaveTie, Stem, Tuplet, Voice, ModifierPosition } from 'vexflow/bravura';
import { Hand, Measure, Note, PPQ, Score, isBlack, noteName, spell, beatLen, Naming } from '../core/score/model';
import { clefFor, Fig, figures, voices } from '../core/score/notation';
import type { NoteState } from '../core/matcher/practice';

export interface ScoreHandle { paint(status: Map<number, NoteState>, current?: Set<number>): void; cursor(tick: number, follow?: boolean): void; hide(ids: Set<number>): void }
interface Props { score: Score; hands?: 'both' | Hand; scale?: number; names?: Naming | null; fingers?: boolean; numbers?: number; onBar?: (bar: number) => void; oneLine?: boolean; maxBars?: number; cursorOn?: boolean; label?: string }
interface Placed { t: number; x: number; sys: number }
const LET = ['c', 'd', 'e', 'f', 'g', 'a', 'b'], ALT: Record<number, string> = { [-2]: 'bb', [-1]: 'b', 0: 'n', 1: '#', 2: '##' }, KEYS = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];
const keyAlt = (key: number, step: number) => (key > 0 ? ([3, 0, 4, 1, 5, 2, 6].indexOf(step) < key ? 1 : 0) : key < 0 ? ([6, 2, 5, 1, 4, 0, 3].indexOf(step) < -key ? -1 : 0) : 0);

export const ScoreView = memo(forwardRef<ScoreHandle, Props>(function ScoreView({ score, hands = 'both', scale = 1, names = null, fingers = false, numbers = 1, onBar, oneLine = false, cursorOn = true, label }, ref) {
  const host = useRef<HTMLDivElement>(null), svg = useRef<HTMLDivElement>(null), cur = useRef<HTMLDivElement>(null), [w, setW] = useState(0);
  const map = useRef<{ heads: Map<number, SVGElement[]>; pos: Placed[]; sys: { y: number; h: number }[]; last: number }>({ heads: new Map(), pos: [], sys: [], last: -1 });
  useLayoutEffect(() => { const e = host.current!; const f = () => setW(Math.floor(e.clientWidth)); f(); const o = new ResizeObserver(f); o.observe(e); return () => o.disconnect(); }, []);
  useEffect(() => { if (w > 60 && svg.current) { try { map.current = { ...draw(svg.current, score, { hands, scale, names, fingers, numbers, oneLine, onBar }, w), last: -1 }; if (cur.current) cur.current.style.opacity = '0'; } catch (e) { console.error('Partitura', e); svg.current.textContent = 'No se ha podido dibujar esta partitura.'; } } }, [score, hands, scale, names, fingers, numbers, oneLine, w]);
  useImperativeHandle(ref, () => ({
    paint(status, current) { for (const [id, els] of map.current.heads) { const s = status.get(id), c = current?.has(id); for (const e of els) { const v = s ?? (c ? 'now' : ''); if (e.dataset.s !== v) { if (v) e.dataset.s = v; else delete e.dataset.s; } } } },
    hide(ids) { for (const [id, els] of map.current.heads) for (const e of els) e.classList.toggle('oculta', ids.has(id)); },
    cursor(tick, follow = true) {
      const { pos, sys } = map.current, c = cur.current; if (!c || !pos.length) return; let i = 0; while (i < pos.length - 1 && pos[i + 1].t <= tick) i++;
      const a = pos[i], b = pos[i + 1]; let x = a.x; if (b && b.sys === a.sys && b.t > a.t) x += ((Math.max(tick, a.t) - a.t) / (b.t - a.t)) * (b.x - a.x); const s = sys[a.sys];
      c.style.opacity = '1'; c.style.height = s.h + 'px'; c.style.transform = `translate(${x}px, ${s.y}px)`;
      if (follow && a.sys !== map.current.last) { map.current.last = a.sys; const sc = host.current!.closest('[data-scroll]') as HTMLElement | null; if (sc) { const top = s.y + host.current!.offsetTop; if (sc.scrollHeight > sc.clientHeight + 4) sc.scrollTo({ top: Math.max(0, top - Math.max(8, (sc.clientHeight - s.h) * 0.25)), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); } }
    },
  }), []);
  return <div className="partitura" ref={host} role="img" aria-label={label ?? `Partitura de ${score.title}`}><div ref={svg} />{cursorOn && <div className="cursor" ref={cur} style={{ opacity: 0 }} />}</div>;
}));

interface DrawOpt { hands: 'both' | Hand; scale: number; names: Naming | null; fingers: boolean; numbers: number; oneLine: boolean; onBar?: (b: number) => void }
function minWidth(s: Score, m: Measure, names: boolean): number { const ns = s.notes.filter(n => n.t < m.t + m.len && n.t >= m.t), ts = new Set(ns.map(n => n.t)); let acc = 0; for (const t of ts) if (ns.some(n => n.t === t && isBlack(n.m))) acc++; return Math.max(90, 34 + ts.size * (names ? 34 : 27) + acc * 6); }
function draw(el: HTMLElement, s: Score, o: DrawOpt, W: number) {
  el.replaceChildren(); const r = new Renderer(el as HTMLDivElement, Renderer.Backends.SVG), ctx = r.getContext(), sc = o.scale, width = W / sc;
  const staves: Hand[] = o.hands === 'both' ? (s.notes.some(n => n.h === 'L') ? (s.notes.some(n => n.h === 'R') ? ['R', 'L'] : ['L']) : ['R']) : [o.hands], M = s.measures, two = staves.length === 2;
  const heads = new Map<number, SVGElement[]>(), pos: Placed[] = [], sysBox: { y: number; h: number }[] = [], mw = M.map(m => minWidth(s, m, !!o.names));
  const head = (i: number) => 52 + Math.abs(M[i].key) * 11 + (i === 0 || M[i].num !== M[i - 1].num || M[i].den !== M[i - 1].den ? 26 : 0);
  const systems: number[][] = []; for (let i = 0; i < M.length;) { let x = head(i) + (two ? 16 : 4) + mw[i], j = i + 1; while (j < M.length && (o.oneLine || x + mw[j] <= width - 6)) { x += mw[j]; j++; } systems.push(Array.from({ length: j - i }, (_, k) => i + k)); i = j; }
  let y = 4; const ties: { a: StaveNote; ai: number; b: StaveNote | null; bi: number }[] = [], openTie = new Map<number, { n: StaveNote; i: number; sys: number }>(); const post: (() => void)[] = [];
  systems.forEach((sys, si) => {
    const t0 = M[sys[0]].t, lm = M[sys[sys.length - 1]], t1 = lm.t + lm.len, inSys = s.notes.filter(n => n.t < t1 && n.t + n.d > t0), by = (h: Hand) => inSys.filter(n => n.h === h);
    const clefs = staves.map(h => clefFor(by(h).filter(n => n.t >= t0), h));
    // espacio vertical según las notas extremas (cada paso diatónico son 5 px)
    const ext = staves.map((h, k) => { const ns = by(h), top = clefs[k] === 'treble' ? 77 : 57, bot = clefs[k] === 'treble' ? 64 : 43; return { up: Math.max(0, Math.max(0, ...ns.map(n => n.m - top)) * 2.95 - 6), down: Math.max(0, ...ns.map(n => bot - n.m)) * 2.95 }; });
    const annU = o.fingers ? 14 : 0, annD = (o.names ? 15 : 0); const y1 = y + ext[0].up + annU, gap = two ? 74 + ext[0].down + ext[1].up * 0.9 + annU + annD : 0, y2 = y1 + gap, bottom = (two ? y2 + ext[1].down : y1 + ext[0].down) + 96 + annD;
    const avail = width - 6 - (two ? 14 : 2), h0 = head(sys[0]), sum = sys.reduce((a, i) => a + mw[i], 0), last = si === systems.length - 1, st = o.oneLine ? 1 : Math.min(last ? 1.5 : 9, (avail - h0) / sum); let x = two ? 14 : 2;
    sys.forEach((mi, k) => {
      const m = M[mi], first = k === 0, mW = mw[mi] * st + (first ? h0 : 0), prev = M[mi - 1];
      const ss = staves.map((h, q) => { const sv = new Stave(x, q ? y2 : y1, mW, { space_above_staff_ln: 3 }); if (first) { sv.addClef(clefs[q]); sv.addKeySignature(KEYS[m.key + 7]); } else if (prev && prev.key !== m.key) sv.addKeySignature(KEYS[m.key + 7], KEYS[prev.key + 7]); if (!prev || prev.num !== m.num || prev.den !== m.den) sv.addTimeSignature(`${m.num}/${m.den}`); if (mi === M.length - 1) sv.setEndBarType(Barline.type.END); if (first && q === 0 && mi > 0) sv.setMeasure(mi + o.numbers); sv.setContext(ctx).draw(); return sv; });
      const nx = Math.max(...ss.map(v => v.getNoteStartX())); ss.forEach(v => v.setNoteStartX(nx));
      if (two) { if (first) { new StaveConnector(ss[0], ss[1]).setType('brace').setContext(ctx).draw(); new StaveConnector(ss[0], ss[1]).setType('singleLeft').setContext(ctx).draw(); } new StaveConnector(ss[0], ss[1]).setType(mi === M.length - 1 ? 'boldDoubleRight' : 'singleRight').setContext(ctx).draw(); }
      const all: Voice[] = [], beams: Beam[] = [], tups: Tuplet[] = [], groups: { v: Voice[]; sv: Stave }[] = [], placed: { sn: StaveNote; f: Fig }[] = [];
      staves.forEach((h, q) => {
        const vs = voices(s.notes.filter(n => n.h === h), m), gv: Voice[] = []; const accState = new Map<string, number>(); const evs: { sn: StaveNote; f: Fig }[] = [];
        vs.forEach((vn, vi) => {
          const multi = vs.length > 1, figs = figures(vn, m), dir = multi ? (vi ? Stem.DOWN : Stem.UP) : undefined, sns: StaveNote[] = []; const whole = figs.length >= 1 && figs.every(f => f.rest);
          const list = whole && figs.length ? [{ ...figs[0], dur: 'w', dots: 0, d: m.len, tuplet: undefined }] : figs;
          for (const f of list) {
            const ns = [...f.notes].sort((a, b) => a.m - b.m), clef = clefs[q]; let sn: StaveNote;
            if (f.rest) { sn = new StaveNote({ clef, keys: [clef === 'treble' ? (multi ? (vi ? 'd/4' : 'g/5') : f.dur === 'w' ? 'd/5' : 'b/4') : multi ? (vi ? 'f/2' : 'b/3') : f.dur === 'w' ? 'f/3' : 'd/3'], duration: f.dur + (whole ? '' : '') + 'r', dots: f.dots, align_center: whole && !multi }); if (multi) sn.setStyle({ fillStyle: '#0000', strokeStyle: '#0000' }); }
            else {
              const sp = ns.map(n => spell(n.m, m.key, n.sp)); sn = new StaveNote({ clef, keys: sp.map(z => `${LET[z.step]}/${z.oct}`), duration: f.dur, dots: f.dots, ...(dir ? { stem_direction: dir } : { auto_stem: true }) });
              if (o.fingers && f.t >= Math.min(...ns.map(n => n.t))) { const fs = ns.filter(n => n.f && n.t >= f.t - 1).map(n => n.f); if (fs.length) { const a = new Annotation((h === 'R' ? fs.reverse() : fs).join(' ')).setFont('Atkinson Hyperlegible, sans-serif', 10).setVerticalJustification(q && !multi ? Annotation.VerticalJustify.TOP : Annotation.VerticalJustify.TOP); sn.addModifier(a, 0); } }
              if (o.names && ns.some(n => n.t >= f.t - 1)) sn.addModifier(new Annotation(ns.map(n => noteName(n.m, o.names!, m.key, n.sp)).join(' ')).setFont('Atkinson Hyperlegible, sans-serif', 9).setVerticalJustification(Annotation.VerticalJustify.BOTTOM), 0);
            }
            if (f.dots) Dot.buildAndAttach([sn], { all: true }); sns.push(sn); evs.push({ sn, f }); placed.push({ sn, f });
          }
          const v = new Voice({ num_beats: m.num, beat_value: m.den }).setMode(Voice.Mode.SOFT); v.addTickables(sns); gv.push(v); all.push(v);
          const tg = new Map<number, StaveNote[]>(); list.forEach((f, i) => { if (f.tuplet !== undefined) tg.set(f.tuplet, [...(tg.get(f.tuplet) ?? []), sns[i]]); }); for (const g of tg.values()) if (g.length > 1 || list.length === 1) tups.push(new Tuplet(g, { num_notes: 3, notes_occupied: 2, ratioed: false, bracketed: g.some(n => !/8|16|32/.test(n.getDuration())) }));
          const grp = m.den === 8 && beatLen(m) > PPQ ? new Fraction(3, 8) : m.den === 8 ? new Fraction(m.num, 8) : m.den === 2 ? new Fraction(1, 2) : new Fraction(1, 4);
          beams.push(...Beam.generateBeams(sns.filter(n => !n.isRest() || true), { groups: [grp], ...(dir ? { stem_direction: dir, maintain_stem_directions: true } : {}) }));
        });
        // alteraciones: orden temporal, por paso y octava
        evs.sort((a, b) => a.f.t - b.f.t).forEach(({ sn, f }) => { if (f.rest) return; [...f.notes].sort((a, b) => a.m - b.m).forEach((n, i) => { const z = spell(n.m, m.key, n.sp), id = z.step + ':' + z.oct, was = accState.get(id) ?? keyAlt(m.key, z.step); if (z.alt !== was) { if (n.t >= f.t - 1 || accState.has(id)) sn.addModifier(new Accidental(ALT[z.alt]), i); accState.set(id, z.alt); } }); });
        groups.push({ v: gv, sv: ss[q] });
      });
      const fm = new Formatter({ softmaxFactor: 10 }); for (const g of groups) if (g.v.length) fm.joinVoices(g.v); fm.format(all, Math.max(30, x + mW - nx - 14));
      groups.forEach(g => g.v.forEach(v => v.draw(ctx, g.sv))); beams.forEach(b => b.setContext(ctx).draw()); tups.forEach(t => t.setContext(ctx).draw());
      const xs = new Map<number, number>(); for (const { sn, f } of placed) { if (f.rest && f.d >= m.len - 1) { if (!xs.has(m.t)) xs.set(m.t, nx + 8); continue; } const ax = sn.getAbsoluteX() + 6; if (!xs.has(f.t) || xs.get(f.t)! > ax) xs.set(f.t, ax); }
      for (const [t, vx] of [...xs].sort((a, b) => a[0] - b[0])) pos.push({ t, x: vx * sc, sys: si }); if (k === sys.length - 1) pos.push({ t: m.t + m.len - 0.01, x: (x + mW - 4) * sc, sys: si });
      for (const { sn, f } of placed) {
        if (f.rest) continue; const ns = [...f.notes].sort((a, b) => a.m - b.m); post.push(() => { const g = (sn as any).getSVGElement?.() as SVGElement | undefined; const hs = g ? Array.from(g.querySelectorAll<SVGElement>('.vf-notehead')) : []; ns.forEach((n, i) => { const e = hs[i]; if (!e) return; e.classList.add(n.h === 'R' ? 'md' : 'mi'); (heads.get(n.id) ?? heads.set(n.id, []).get(n.id)!).push(e); }); });
        ns.forEach((n, i) => { const w = openTie.get(n.id); if (w) { if (w.sys === si) ties.push({ a: w.n, ai: w.i, b: sn, bi: i }); else { ties.push({ a: w.n, ai: w.i, b: null, bi: 0 }); } openTie.delete(n.id); } if (n.t + n.d > f.t + f.d + 1 && (f.tieNext || n.t + n.d > m.t + m.len + 1)) openTie.set(n.id, { n: sn, i, sys: si }); });
      }
      if (o.onBar) { const g = document.createElementNS('http://www.w3.org/2000/svg', 'rect'); const bx = x, by1 = y; post.push(() => { g.setAttribute('x', String(bx)); g.setAttribute('y', String(by1)); g.setAttribute('width', String(mW)); g.setAttribute('height', String(bottom - by1)); g.setAttribute('class', 'zona'); g.addEventListener('click', () => o.onBar!(mi)); el.querySelector('svg')!.appendChild(g); }); }
      x += mW;
    });
    sysBox.push({ y: (y1 + 22) * sc, h: ((two ? y2 : y1) - y1 + 76) * sc }); y = bottom;
    if (o.oneLine) (el.firstChild as SVGElement).setAttribute('data-w', String(x));
  });
  for (const t of ties) try { new StaveTie({ first_note: t.a, last_note: t.b as any, first_indices: [t.ai], last_indices: [t.bi] }).setContext(ctx).draw(); } catch { /* ligadura fuera de sistema */ }
  post.forEach(f => f()); const H = y; r.resize(width * sc, H * sc); const g = el.querySelector('svg')!; g.setAttribute('viewBox', `0 0 ${width} ${H}`); g.setAttribute('width', String(width * sc)); g.setAttribute('height', String(H * sc)); g.style.width = width * sc + 'px'; g.style.height = H * sc + 'px';
  return { heads, pos, sys: sysBox };
}
void ModifierPosition;
