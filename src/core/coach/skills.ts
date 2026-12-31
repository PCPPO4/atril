import { Score, Step, isBlack, PPQ } from '../score/model';
import { PassResult } from '../matcher/practice';
/** Memoria de habilidades: aciertos y fallos con olvido gradual. */
export interface Skill { ok: number; bad: number; at: number }
export type Skills = Record<string, Skill>;
export function mark(s: Skills, key: string, ok: boolean, w = 1, now = Date.now()) { const k = (s[key] ??= { ok: 0, bad: 0, at: now }); k.ok *= 0.985; k.bad *= 0.985; if (ok) k.ok += w; else k.bad += w; k.at = now; }
export const strength = (k?: Skill) => (k ? (k.ok + 1) / (k.ok + k.bad + 2) : 0.5);
export const SKILL_NAME: Record<string, string> = { derecha: 'Mano derecha', izquierda: 'Mano izquierda', juntas: 'Manos juntas', acordes: 'Acordes', saltos: 'Saltos y cambios de posición', corcheas: 'Notas rápidas', negras: 'Teclas negras', pulso: 'Pulso regular', lectura: 'Lectura', oido: 'Oído', ritmo: 'Ritmo', cambios: 'Cambios de acorde' };
export function learnFrom(sk: Skills, score: Score, steps: Step[], r: PassResult, now = Date.now()) {
  steps.forEach((s, i) => {
    const x = r.results[i]; if (!x) return; const ok = !x.fails, hs = new Set(s.notes.map(n => n.h)); mark(sk, hs.size > 1 ? 'juntas' : hs.has('R') ? 'derecha' : 'izquierda', ok, 1, now);
    if (s.notes.length > hs.size) mark(sk, 'acordes', ok, 1, now); if (s.notes.some(n => isBlack(n.m))) mark(sk, 'negras', ok, 1, now);
    const p = steps[i - 1]; if (p) { if (s.t - p.t < PPQ) mark(sk, 'corcheas', ok && Math.abs(x.dev ?? 0) < 0.15, 1, now); for (const h of hs) { const a = p.notes.filter(n => n.h === h), b = s.notes.filter(n => n.h === h); if (a.length && b.length && Math.abs(a[0].m - b[0].m) > 7) { mark(sk, 'saltos', ok, 1, now); break; } } }
    if (x.dev !== undefined) mark(sk, 'pulso', Math.abs(x.dev) < 0.15, 0.5, now);
  });
}
export interface Advice { id: string; title: string; why: string; go: string }
/** Consejero por reglas. `go` es la ruta de la app que lo trabaja. */
export function advise(sk: Skills, recent: { bias: number; timing: number; accuracy: number; hands: string }[]): Advice[] {
  const out: (Advice & { p: number })[] = [], n = (k: string) => (sk[k]?.ok ?? 0) + (sk[k]?.bad ?? 0), st = (k: string) => strength(sk[k]); const add = (p: number, id: string, title: string, why: string, go: string) => out.push({ p, id, title, why, go });
  const w = recent.slice(-12), bias = w.length ? w.reduce((a, x) => a + x.bias, 0) / w.length : 0;
  if (w.length >= 4 && bias < -0.06) add(0.9, 'corres', 'Te adelantas al pulso', `De media tocas ${Math.round(-bias * 1000)} ms antes. Practica el ritmo solo, sin preocuparte de las notas.`, '#/entrenar/ritmo');
  if (w.length >= 4 && bias > 0.09) add(0.8, 'tarde', 'Llegas tarde a las notas', 'Suele pasar cuando la vista va justo sobre la nota que tocas. Baja el tempo y mira un tiempo por delante.', '#/entrenar/lectura');
  if (n('izquierda') > 20 && st('izquierda') < st('derecha') - 0.08) add(st('derecha') - st('izquierda') + 0.4, 'izq', 'La izquierda va por detrás', 'Falla bastante más que la derecha. Dedícale una pasada extra sola antes de juntar.', '#/entrenar/tecnica');
  if (n('juntas') > 20 && st('juntas') < 0.8) add(0.9 - st('juntas') + 0.3, 'juntas', 'Al juntar las manos se te descoloca', 'Junta solo dos compases, muy lento, y di en voz alta «juntas, derecha, izquierda» según toque.', '#/entrenar/tecnica');
  if (n('saltos') > 12 && st('saltos') < 0.8) add(0.95 - st('saltos') + 0.3, 'saltos', 'Fallas al cambiar de posición', 'Practica solo el salto: toca la nota de antes, mueve la mano sin tocar, comprueba y toca.', '#/entrenar/tecnica');
  if (n('corcheas') > 20 && st('corcheas') < 0.78) add(0.9 - st('corcheas') + 0.3, 'corch', 'Las notas rápidas salen irregulares', 'Tócalas con ritmos: larga-corta y luego corta-larga. Después, iguales.', '#/entrenar/ritmo');
  if (n('acordes') > 12 && st('acordes') < 0.8) add(0.9 - st('acordes') + 0.3, 'acor', 'Los acordes no suenan completos', 'Prepara la forma de la mano en el aire antes de bajar. Todos los dedos llegan a la vez.', '#/entrenar/acordes');
  if (n('negras') > 12 && st('negras') < 0.78) add(0.9 - st('negras') + 0.2, 'negras', 'Se te escapan las teclas negras', 'Coloca la mano un poco más hacia dentro del teclado para llegar sin estirar.', '#/entrenar/lectura');
  if (n('lectura') > 20 && st('lectura') < 0.8) add(0.9 - st('lectura') + 0.2, 'lect', 'La lectura aún te frena', 'Cinco minutos diarios de notas sueltas bastan para notarlo en dos semanas.', '#/entrenar/lectura');
  return out.sort((a, b) => b.p - a.p).slice(0, 3);
}
