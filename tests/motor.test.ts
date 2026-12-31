import { describe, expect, it } from 'vitest';
import { Practice, Out, PracticeOptions } from '../src/core/matcher/practice';
import { COUNT, LOW } from '../src/core/dsp/detector';
import { textScore } from '../src/core/score/texto';
import { tickToSec } from '../src/core/score/model';
import { newProgress, applyPass, taskFor, nextFrag } from '../src/core/coach/song';
const s = textScore({ title: 'x', bpm: 60, R: 'C4:q D E F | G F E D | C E G C5 | C4:w', L: 'C3:w | G2:w | C3:w | C3:w' });
const mk = (o: Partial<PracticeOptions> = {}) => { const ev: Out[] = []; const p = new Practice({ score: s, hands: 'R', mode: 'aprender', rate: 1, mic: false, emit: e => ev.push(e), ...o }); p.start(0); return { p, ev }; };
const play = (p: Practice, from = 1, off = 0) => { p.steps.slice(p.idx).forEach(st => st.notes.forEach(n => p.note(n.m, from + tickToSec(s, st.t) / p.rate + off))); };
describe('modo adaptativo', () => {
  it('una pasada correcta es limpia y perfecta', () => { const { p, ev } = mk(); play(p); const r = ev.find(e => e.type === 'pass') as any; expect(r.result).toMatchObject({ clean: true, perfect: true, accuracy: 1 }); });
  it('1.º fallo espera, 2.º vuelve un compás con digitación, 3.º reinicia y baja tempo', () => {
    const { p, ev } = mk(); let t = 1; const ok = () => p.note(p.expected()[0], (t += 1)), no = () => p.note(61, (t += 1));
    while (p.idx < 5) ok(); no(); expect(p.idx).toBe(5); expect(ev.at(-1)).toMatchObject({ type: 'wrong', count: 1 });
    no(); expect(p.idx).toBe(4); expect(ev.some(e => e.type === 'finger')).toBe(true);
    ok(); no(); expect(p.idx).toBe(0); expect(p.rate).toBe(0.85);
    while (p.idx < 5) ok(); no(); expect(ev.at(-1)).toMatchObject({ type: 'suggest', what: 'reducir' });
  });
  it('acorde: espera a tener todas las notas', () => { const { p } = mk({ hands: 'both' }); p.note(60, 1); expect(p.idx).toBe(0); p.note(48, 1.05); expect(p.idx).toBe(1); });
  it('el botón de duda avanza sin contar fallo', () => { const { p, ev } = mk(); p.accept(1); expect(p.idx).toBe(1); expect(p.results[0].fails).toBe(0); expect(ev.at(-1)).toMatchObject({ doubt: true }); });
  it('volver atrás respeta el destino elegido', () => { const { p } = mk({ mode: 'volver', rules: { backTo: 'fragmento' } }); let t = 1; while (p.idx < 6) p.note(p.expected()[0], (t += 1)); p.note(61, (t += 1)); expect(p.idx).toBe(0); });
  it('tocar a destiempo no es limpio', () => { const { p, ev } = mk(); let t = 1; while (!p.finished) p.note(p.expected()[0], (t += p.idx % 2 ? 0.4 : 1.7)); expect((ev.at(-1) as any).result.clean).toBe(false); });
});
describe('a tempo', () => {
  it('no se detiene, cuenta omisiones y mide el retraso', () => {
    const { p, ev } = mk({ mode: 'tempo', countIn: 4 }); const T = p.startTime(); expect(T).toBe(4);
    for (let t = 0; t < 22; t += 0.05) { p.tick(t); p.steps.forEach((st, i) => { const at = p.timeOf(st.t) + 0.05; if (i !== 3 && at >= t && at < t + 0.05) p.note(st.notes[0].m, at); }); }
    const r = (ev.at(-1) as any).result; expect(r.right).toBe(r.steps - 1); expect(r.results[3].miss).toBe(true); expect(r.bias).toBeCloseTo(0.05, 2);
  });
  it('ritmo: cualquier tecla vale', () => { const { p, ev } = mk({ mode: 'ritmo' }); for (let t = 0; t < 18; t += 0.05) { p.tick(t); p.steps.forEach(st => { const at = p.timeOf(st.t); if (at >= t && at < t + 0.05) p.note(90, at); }); } expect((ev.at(-1) as any).result.clean).toBe(true); });
});
describe('plan de canción', () => {
  it('recorre las etapas hasta aprender el fragmento y unir', () => {
    const p = newProgress('a', s, 'original', 2); expect(p.frags.length).toBe(2); const seen: string[] = []; let guard = 0;
    while (nextFrag(p) >= 0 && guard++ < 200) { const i = nextFrag(p), t = taskFor(s, p, i); if (seen.at(-1) !== i + t.stage) seen.push(i + t.stage); applyPass(s, p, i, { steps: 5, right: 5, doubts: 0, accuracy: 1, timing: 1, bias: 0, clean: true, perfect: false, rate: t.rate, results: [], seconds: 10 }); }
    expect(seen).toEqual(['0escuchar', '0derecha', '0izquierda', '0juntas', '0tempo', '1escuchar', '1derecha', '1izquierda', '1juntas', '1tempo', '1unir']); expect(guard).toBeLessThan(80);
  });
});

describe('robustez ante el micrófono', () => {
  const ev = (time: number, notes: number[], o: any = {}) => { const act = new Float32Array(COUNT), sup = new Float32Array(COUNT), odd = new Float32Array(COUNT).fill(0.7); for (const m of notes) { act[m - LOW] = 1; sup[m - LOW] = 1; } return { time, stage: 2 as const, id: Math.round(time * 1000), act, sup, odd, fit: 0.9, level: -30, gain: 0.9, drop: 1, ...o }; };
  const mk = () => { const out: any[] = [], e = new Practice({ score: textScore({ title: 'x', bpm: 60, R: 'C4:q D E F | G A B C5' }), hands: 'R', mode: 'aprender', rate: 1, emit: o => out.push(o) }); e.start(0); return { e, out, wrong: () => out.filter(o => o.type === 'wrong').length }; };
  it('ignora el eco del mismo ataque', () => { const { e, wrong } = mk(); e.evidence(ev(1, [60]), 1); e.evidence(ev(1.07, [60]), 1.07); expect(e.idx).toBe(1); expect(wrong()).toBe(0); });
  it('si no oyó una nota y sigues, te alcanza sin acusar', () => { const { e, wrong } = mk(); e.evidence(ev(1, [60]), 1); e.evidence(ev(3, [64]), 3); expect(e.idx).toBe(3); expect(wrong()).toBe(0); expect(e.results[1].doubt).toBe(true); });
  it('pero una tecla equivocada a su hora sí es un fallo', () => { const { e, wrong } = mk(); e.evidence(ev(1, [60]), 1); e.evidence(ev(2, [64]), 2); expect(e.idx).toBe(1); expect(wrong()).toBe(1); });
  it('un golpe seco ni acusa ni hace avanzar', () => { const { e, wrong } = mk(); for (const t of [1, 2, 3]) e.evidence(ev(t, [40, 41, 42, 50], { drop: 25 }), t); expect(e.idx).toBe(0); expect(wrong()).toBe(0); });
});
