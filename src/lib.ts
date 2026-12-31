import { Score } from './core/score/model'; import { textScore } from './core/score/texto'; import { unpack } from './content/pack'; import { OWN } from './content/piezas'; import { DRILLS } from './content/tecnica'; import { transpose, fitRange, makeVersion, Version, difficulty } from './core/score/arrange'; import { idb, Imported, store } from './store'; import { range } from './ui/Piano';
export interface Entry { id: string; t: string; c: string; o?: string; l: number; w: string[]; b: number; s: number; r: 0 | 1; k: string[]; lic?: string; src?: string; out?: number; key: number; h: number }
let idx: Promise<Entry[]> | null = null;
export const loadIndex = () => (idx ??= fetch(`${import.meta.env.BASE_URL}catalogo/indice.json`).then(r => { if (!r.ok) throw new Error('No se ha podido leer el catálogo.'); return r.json() as Promise<Entry[]>; }).catch(e => { idx = null; throw e; }));
const cache = new Map<string, Score>();
/** Carga una pieza por id: propia, ejercicio, importada (i…) o del catálogo. */
export async function loadScore(id: string): Promise<Score> {
  const c = cache.get(id); if (c) return c; let s: Score; const own = [...OWN, ...DRILLS].find(p => p.id === id);
  if (own) s = textScore(own); else if (/^i\d/.test(id)) { const i = await idb.get<Imported>('scores', id); if (!i) throw new Error('Esta partitura ya no está en el dispositivo. Vuelve a importarla.'); s = i.score; }
  else { let r: Response; try { r = await fetch(`${import.meta.env.BASE_URL}catalogo/${id}.json`); } catch { throw new Error('Esta pieza se descarga la primera vez y ahora no hay conexión.'); } if (!r.ok) throw new Error('No se encuentra esa pieza.'); s = unpack(await r.json()); }
  cache.set(id, s); return s;
}
export const forget = (id: string) => cache.delete(id);
export async function loadVersion(id: string, v: Version, trans = 0): Promise<Score> { const s = transpose(await loadScore(id), trans), [lo, hi] = range(store.get().settings.keys); return fitRange(makeVersion(s, v), lo, hi).score; }
export async function saveImported(score: Score, origin: string, id = 'i' + Date.now()): Promise<string> { await idb.put('scores', id, { id, score, date: Date.now(), origin } satisfies Imported); forget(id); store.set(s => { s.imported = [{ id, title: score.title, composer: score.composer, level: difficulty(score).level, date: Date.now() }, ...s.imported.filter(x => x.id !== id)]; }); return id; }
export async function removeImported(id: string) { await idb.del('scores', id); forget(id); store.set(s => { s.imported = s.imported.filter(x => x.id !== id); const g = { ...s.songs }; for (const k of Object.keys(g)) if (k.startsWith(id + '~')) delete g[k]; s.songs = g; if (s.current?.startsWith(id + '~')) s.current = null; }); }
export const songKey = (id: string, v: Version) => `${id}~${v}`; export const splitKey = (k: string): [string, Version] => { const i = k.lastIndexOf('~'); return [k.slice(0, i), k.slice(i + 1) as Version]; };
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** Búsqueda por título, autor, estilo o nivel. Tolera acentos y palabras sueltas. */
export function search(l: Entry[], q: string, f: { min: number; max: number; tag?: string; only61?: boolean }): Entry[] {
  const w = norm(q).split(/\s+/).filter(x => x && !['de', 'la', 'el', 'en', 'n.º', 'the', 'of'].includes(x));
  return l.filter(e => e.l >= f.min - 0.5 && e.l < f.max + 0.5 && (!f.tag || (f.tag === 'revisadas' ? e.r : e.k.includes(f.tag))) && (!f.only61 || !e.out)).map(e => { const t = norm(e.t), h = norm([e.t, e.c, e.o, ...e.k].join(' ')); let sc = e.r ? 0.5 : 0; for (const x of w) { if (t.startsWith(x)) sc += 4; else if (t.includes(x)) sc += 3; else if (h.includes(x)) sc += 2; else return null; } return { e, sc }; }).filter(x => x !== null).sort((a, b) => (w.length ? b.sc - a.sc : 0) || a.e.l - b.e.l || b.e.r - a.e.r).map(x => x.e);
}
