import { Score, tickToSec } from '../core/score/model'; import { now, playNote, stopAll, unlock } from '../audio/engine';
let timer = 0;
/** Reproduce una partitura sin pantalla de práctica. Devuelve la duración en segundos. */
export async function playScore(s: Score, rate = 1, from = 0): Promise<number> { await unlock(); stopScore(); const t0 = now() + 0.15, ns = s.notes.filter(n => n.t >= from), o = tickToSec(s, from); let i = 0; const f = () => { while (i < ns.length) { const n = ns[i], a = t0 + (tickToSec(s, n.t) - o) / rate; if (a > now() + 0.8) break; playNote(n.m, a, (tickToSec(s, n.t + n.d) - tickToSec(s, n.t)) / rate, n.v ?? 0.62); i++; } if (i >= ns.length) { clearInterval(timer); timer = 0; } }; f(); timer = window.setInterval(f, 200); const l = s.notes[s.notes.length - 1]; return l ? (tickToSec(s, l.t + l.d) - o) / rate : 0; }
export function stopScore() { clearInterval(timer); timer = 0; stopAll(); }
if (typeof window !== 'undefined') window.addEventListener('hashchange', stopScore);
