import type { State } from '../../store'; import { LESSONS, Lesson } from '../../content/curso'; import { strength } from './skills'; import { today, weakestFrag } from './song';
export interface Block { id: string; min: number; title: string; why: string; href: string }
export const nextLesson = (s: State): Lesson | undefined => LESSONS.find(l => !s.lessons[l.id]?.done);
export const isTrainingOf = (p: string) => ({ oido: 'Oído', ritmo: 'Ritmo', acordes: 'Cambios de acorde', lectura: 'Lectura' })[p] ?? p;
/** Prepara la sesión del día a partir del progreso. Función pura: misma entrada, misma sesión. */
export function buildSession(s: State, minutes: number, now = Date.now()): Block[] {
  const out: Block[] = [], day = Math.floor(today(now) / 864e5), les = nextLesson(s), done = Object.values(s.lessons).filter(l => l.done).length, song = s.current && s.songs[s.current] ? s.current : null; const enc = encodeURIComponent, k = minutes / 25;
  if (minutes >= 20) out.push({ id: 'cuerpo', min: 3, title: 'Cuerpo y calentamiento', why: 'Soltar hombros y muñecas antes de tocar', href: '#/entrenar/cuerpo' });
  if (les) out.push({ id: 'leccion', min: Math.max(4, Math.round((done < 4 ? 12 : 5) * k)), title: les.t, why: les.goal, href: '#/leccion/' + les.id });
  else out.push({ id: 'leccion', min: Math.round(5 * k), title: 'Técnica', why: 'Una escala y un ejercicio de tu etapa', href: '#/entrenar/tecnica' });
  if (song) { const p = s.songs[song], w = weakestFrag(p, now), left = p.frags.some(f => f.stage !== 'hecho'); out.push({ id: 'cancion', min: Math.max(5, Math.round(10 * k)), title: p.title, why: w >= 0 && p.frags[w].fails > 0.4 ? `Empezamos por los compases ${p.frags[w].a + 1} a ${p.frags[w].b + 1}, que son los que más fallan` : left ? 'Seguimos por donde lo dejaste' : 'Ya la sabes: tócala entera', href: `#/cancion/${enc(song)}/practicar` }); }
  else if (done >= 3) out.push({ id: 'cancion', min: Math.round(10 * k), title: 'Elige una canción', why: 'Busca una de tu nivel o importa la tuya', href: '#/canciones' });
  if (minutes >= 20 && done >= 3) { const op: [string, number][] = [['oido', strength(s.skills.oido)], ['ritmo', strength(s.skills.ritmo)], ...(done > 21 ? [['acordes', strength(s.skills.cambios)] as [string, number]] : []), ['lectura', strength(s.skills.lectura)]]; const weak = [...op].sort((a, b) => a[1] - b[1])[0], pick = weak[1] < 0.7 && day % 2 ? weak[0] : op[day % op.length][0]; out.push({ id: 'alterna', min: Math.round(4 * k), title: isTrainingOf(pick), why: pick === weak[0] && weak[1] < 0.7 ? 'Es lo que más te está costando' : 'Hoy toca variar', href: '#/entrenar/' + pick }); }
  const due = dueReviews(s, now)[0]; if (due && minutes >= 10) out.push({ id: 'repaso', min: 3, title: 'Repaso: ' + due.title, why: due.why, href: due.href }); else if (minutes >= 20 && done >= 1) out.push({ id: 'repaso', min: 3, title: 'Toca por gusto', why: 'Lo que te apetezca, sin evaluación', href: '#/libre' });
  if (minutes < 20) return out.filter(b => b.id === 'cancion' || b.id === 'leccion' || b.id === 'repaso').filter((b, _i, a) => !(b.id === 'leccion' && a.some(x => x.id === 'cancion') && day % 2 === 0 && done > 4)).slice(0, 2);
  return out;
}
export function dueReviews(s: State, now = Date.now()): { title: string; why: string; href: string; due: number }[] {
  const o: { title: string; why: string; href: string; due: number }[] = []; for (const [k, p] of Object.entries(s.songs)) { if (p.done && p.due && p.due <= now) o.push({ title: p.title, why: 'Para que no se te olvide', href: `#/cancion/${encodeURIComponent(k)}/entera`, due: p.due }); }
  for (const [id, l] of Object.entries(s.lessons)) if (l.done && l.due && l.due <= now) { const x = LESSONS.find(q => q.id === id); if (x) o.push({ title: x.t, why: 'Repaso espaciado de una lección', href: '#/leccion/' + id, due: l.due }); }
  return o.sort((a, b) => a.due - b.due);
}
export function daysAway(s: State, now = Date.now()): number { const l = s.log[s.log.length - 1]; return l ? Math.floor((today(now) - today(l.at)) / 864e5) : 0; }
export function week(s: State, now = Date.now()): { day: string; on: boolean; today: boolean; future: boolean }[] { const t = today(now), dow = (new Date(t).getDay() + 6) % 7, days = new Set(s.log.map(l => today(l.at))); return ['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((d, i) => { const x = new Date(t); x.setDate(x.getDate() - dow + i); return { day: d, on: days.has(x.getTime()), today: i === dow, future: i > dow }; }); }
