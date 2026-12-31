import { describe, expect, it } from 'vitest';
import { buildSession, daysAway, dueReviews, nextLesson, week } from '../src/core/coach/session';
import { newProgress } from '../src/core/coach/song';
import { LESSONS } from '../src/content/curso';
import { OWN } from '../src/content/piezas';
import { textScore } from '../src/core/score/texto';
import { defaults, State } from '../src/store';

const now = new Date(2027, 0, 13, 18).getTime(), day = 864e5;
const conLecciones = (n: number): State => { const s = defaults(); for (const l of LESSONS.slice(0, n)) s.lessons[l.id] = { done: now - 9 * day, parts: [] }; return s; };
const conCancion = (n: number) => { const s = conLecciones(n), p = OWN[0]; s.songs.x = newProgress('x', textScore(p), 'original', 4); s.songs.x.title = 'Mi tema'; s.current = 'x'; return s; };

describe('sesión del día', () => {
  it('el primer día propone cuerpo y la primera lección', () => { const b = buildSession(defaults(), 25, now); expect(b.map(x => x.id)).toEqual(['cuerpo', 'leccion']); expect(b[1].href).toBe('#/leccion/' + LESSONS[0].id); });
  it('dura más o menos lo pedido', () => { for (const m of [20, 25, 30]) { const t = buildSession(conCancion(8), m, now).reduce((a, x) => a + x.min, 0); expect(Math.abs(t - m)).toBeLessThanOrEqual(5); } });
  it('incluye la canción actual', () => { expect(buildSession(conCancion(8), 25, now).find(x => x.id === 'cancion')?.title).toBe('Mi tema'); });
  it('la sesión corta tiene como mucho dos bloques y nunca queda vacía', () => { for (let d = 0; d < 6; d++) for (const s of [defaults(), conLecciones(6), conCancion(8), conCancion(LESSONS.length)]) { const n = buildSession(s, 10, now + d * day).length; expect(n).toBeGreaterThan(0); expect(n).toBeLessThanOrEqual(2); } });
  it('señala los compases que más fallan', () => { const s = conCancion(8); s.songs.x.frags[0].fails = 2; s.songs.x.frags[0].passes = 6; s.songs.x.frags[0].stage = 'derecha'; expect(buildSession(s, 25, now).find(x => x.id === 'cancion')!.why).toContain('más fallan'); });
  it('con el curso acabado sigue habiendo plan', () => { const s = conCancion(LESSONS.length); expect(nextLesson(s)).toBeUndefined(); expect(buildSession(s, 25, now).length).toBeGreaterThan(2); });
  it('los repasos vencidos salen por orden', () => { const s = conLecciones(3); s.lessons[LESSONS[0].id].due = now - day; s.lessons[LESSONS[1].id].due = now - 3 * day; s.lessons[LESSONS[2].id].due = now + day; expect(dueReviews(s, now).map(x => x.title)).toEqual([LESSONS[1].t, LESSONS[0].t]); });
  it('cuenta los días fuera y la semana de lunes a domingo', () => { const s = defaults(); s.log = [{ at: now - 2 * day, min: 20, kind: 'curso', what: 'x' }]; expect(daysAway(s, now)).toBe(2); const w = week(s, now); expect(w.map(x => x.on)).toEqual([true, false, false, false, false, false, false]); expect(w[2].today).toBe(true); });
});
