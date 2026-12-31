import { unzipSync, strFromU8 } from 'fflate';
import { Note, PPQ, Score, makeMeasures, sortNotes, Tempo } from './model';
import { quantize } from './quantize';
import { splitHands } from './midi';

/** Lee .mxl (comprimido) o texto MusicXML. */
export function xmlText(buf: Uint8Array): string {
  if (buf[0] === 0x50 && buf[1] === 0x4b) {
    const z = unzipSync(buf, { filter: f => /\.(xml|musicxml)$/i.test(f.name) && f.originalSize < 60e6 });
    const c = z['META-INF/container.xml'] ? strFromU8(z['META-INF/container.xml']).match(/full-path="([^"]+)"/)?.[1] : undefined;
    const n = c && z[c] ? c : Object.keys(z).find(k => !k.startsWith('META-INF'));
    if (!n) throw new Error('El archivo .mxl no contiene ninguna partitura.');
    return strFromU8(z[n]);
  }
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  return new TextDecoder().decode(buf);
}
const num = (e: Element | null | undefined, d = 0) => { const v = parseFloat(e?.textContent ?? ''); return Number.isFinite(v) ? v : d; };
const kid = (e: Element, n: string) => { for (const c of Array.from(e.children)) if (c.tagName === n) return c; return null; };
export interface XmlPart { id: string; name: string; staves: number; notes: number }
export function xmlParts(doc: Document): XmlPart[] {
  const names = new Map(Array.from(doc.querySelectorAll('score-part')).map(p => [p.getAttribute('id')!, p.querySelector('part-name')?.textContent?.trim() || 'Parte']));
  return Array.from(doc.querySelectorAll('score-partwise > part')).map(p => ({ id: p.getAttribute('id')!, name: names.get(p.getAttribute('id')!) ?? 'Parte', staves: Math.max(1, ...Array.from(p.querySelectorAll('attributes > staves')).map(s => num(s, 1))), notes: p.querySelectorAll('note > pitch').length }));
}
/** Convierte MusicXML a partitura interna. Despliega repeticiones simples y casillas. */
export function parseMusicXml(text: string, fallbackTitle = 'Partitura', partIds?: string[], Parser: { new(): DOMParser } = DOMParser): Score {
  const doc = new Parser().parseFromString(text, 'application/xml');
  if (!doc.querySelector('score-partwise')) throw new Error(doc.querySelector('score-timewise') ? 'MusicXML «timewise»: ábrelo en MuseScore y guárdalo de nuevo.' : 'El archivo no es MusicXML válido.');
  const info = xmlParts(doc), chosen = partIds ?? (() => { const two = info.filter(p => p.staves >= 2), pn = info.filter(p => /pian|klav|tecl|keyb/i.test(p.name)); const c = two.length ? [two.find(p => pn.includes(p)) ?? two[0]] : pn.length ? pn.slice(0, 2) : info.slice(0, 2); return c.map(p => p.id); })();
  const parts = Array.from(doc.querySelectorAll('score-partwise > part')).filter(p => chosen.includes(p.getAttribute('id')!)); if (!parts.length) throw new Error('La partitura no tiene partes que tocar.');
  const M = parts[0] ? Array.from(parts[0].children).filter(c => c.tagName === 'measure') : [], order = unfold(M);
  const notes: (Note & { tie?: 'start' | 'stop' | 'both'; vk: string })[] = [], sigs: { t: number; num: number; den: number }[] = [], keys: { t: number; key: number }[] = [], tempos: Tempo[] = []; let mstart: number[] = [], pickup = 0, total = 0;
  parts.forEach((part, pi) => {
    const ms = Array.from(part.children).filter(c => c.tagName === 'measure');
    // atributos vigentes por compás (el orden desplegado puede saltar)
    let div = 1, trans = 0, sig = { num: 4, den: 4 }, key = 0; const st = ms.map(m => { const s0 = { div, trans, sig, key }; for (const a of Array.from(m.children).filter(c => c.tagName === 'attributes')) { div = num(kid(a, 'divisions'), div) || 1; const ti = kid(a, 'time'); if (ti && kid(ti, 'beats')) sig = { num: ti.querySelector('beats')!.textContent!.split('+').reduce((x, y) => x + +y, 0) || 4, den: num(ti.querySelector('beat-type'), 4) }; const k = kid(a, 'key'); if (k) key = num(kid(k, 'fifths')); const tr = kid(a, 'transpose'); if (tr) trans = num(kid(tr, 'chromatic')) + 12 * num(kid(tr, 'octave-change')); } return { ...s0, div: s0.div, sig, key }; });
    let t0 = 0; const starts: number[] = [];
    order.forEach((mi, oi) => {
      const m = ms[mi]; if (!m) return; let { div: d, trans: tr } = st[mi]; const nominal = (st[mi].sig.num * PPQ * 4) / st[mi].sig.den; const base = pi ? mstart[oi] : t0; let pos = 0, last = 0, mx = 0;
      if (!pi) { starts.push(base); if (!sigs.length || sigs[sigs.length - 1].num !== st[mi].sig.num || sigs[sigs.length - 1].den !== st[mi].sig.den) sigs.push({ t: base, ...st[mi].sig }); if (!keys.length || keys[keys.length - 1].key !== st[mi].key) keys.push({ t: base, key: st[mi].key }); }
      for (const e of Array.from(m.children)) {
        if (e.tagName === 'attributes') { d = num(kid(e, 'divisions'), d) || 1; const x = kid(e, 'transpose'); if (x) tr = num(kid(x, 'chromatic')) + 12 * num(kid(x, 'octave-change')); }
        else if (e.tagName === 'backup') pos -= (num(kid(e, 'duration')) * PPQ) / d;
        else if (e.tagName === 'forward') { pos += (num(kid(e, 'duration')) * PPQ) / d; mx = Math.max(mx, pos); }
        else if (e.tagName === 'direction' || e.tagName === 'sound') { const s = e.tagName === 'sound' ? e : e.querySelector('sound[tempo]'); const b = s && parseFloat(s.getAttribute('tempo') ?? ''); if (b && !pi) tempos.push({ t: Math.round(base + pos), bpm: b }); else if (!pi) { const mt = e.querySelector('metronome'); const pm = mt && num(mt.querySelector('per-minute')); if (mt && pm) { const u = ({ half: 2, quarter: 1, eighth: 0.5, whole: 4 } as Record<string, number>)[mt.querySelector('beat-unit')?.textContent ?? ''] ?? 1; tempos.push({ t: Math.round(base + pos), bpm: pm * u * (mt.querySelector('beat-unit-dot') ? 1.5 : 1) }); } } }
        else if (e.tagName === 'note') {
          if (kid(e, 'grace') || kid(e, 'cue')) continue;
          const du = (num(kid(e, 'duration')) * PPQ) / d, chord = !!kid(e, 'chord'), at = chord ? last : pos; if (!chord) { last = pos; pos += du; mx = Math.max(mx, pos); }
          const p = kid(e, 'pitch'); if (!p) continue;
          const step = kid(p, 'step')!.textContent!.trim(), alt = Math.round(num(kid(p, 'alter'))), oct = num(kid(p, 'octave'));
          const ties = Array.from(e.children).filter(c => c.tagName === 'tie').map(c => c.getAttribute('type')), staff = num(kid(e, 'staff'), 1);
          const f = parseInt(e.querySelector('notations fingering')?.textContent ?? '');
          const h = parts.length > 1 && info.find(i => i.id === part.getAttribute('id'))!.staves < 2 ? (pi ? 'L' : 'R') : staff >= 2 ? 'L' : 'R';
          notes.push({ id: 0, t: base + at, d: du, m: 12 * (oct + 1) + { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[step]! + alt + tr, h, f: f >= 1 && f <= 5 ? f : undefined, sp: tr ? undefined : step + (alt > 0 ? '#'.repeat(alt) : 'b'.repeat(-alt)), vk: pi + ':' + staff, tie: ties.includes('start') && ties.includes('stop') ? 'both' : ties.includes('start') ? 'start' : ties.includes('stop') ? 'stop' : undefined });
        }
      }
      if (!pi) { let len = mx || nominal; if (oi === 0 && len < nominal - 1) pickup = len; else if (len < nominal && m.getAttribute('implicit') !== 'yes') len = nominal; if (oi && len !== nominal) sigs.push({ t: base + len, ...st[mi].sig }); t0 = base + len; total = t0; }
    });
    if (!pi) mstart = starts;
  });
  if (!notes.length) throw new Error('La partitura no contiene notas de piano.');
  // une ligaduras de unión
  notes.sort((a, b) => a.t - b.t); const open = new Map<string, Note>(), res: Note[] = [];
  for (const { tie, vk, ...n } of notes) { const k = vk + n.m, o = open.get(k); if ((tie === 'stop' || tie === 'both') && o && Math.abs(o.t + o.d - n.t) < 8) { o.d += n.d; if (tie === 'stop') open.delete(k); continue; } res.push(n); if (tie === 'start' || tie === 'both') open.set(k, n); else open.delete(k); }
  if (parts.length === 1 && info.find(i => i.id === parts[0].getAttribute('id'))!.staves < 2) { const pol = res.some((n, i) => res[i + 1]?.t === n.t); if (pol) splitHands(res).forEach((h, i) => (res[i].h = h)); }
  const tp = tempos.sort((a, b) => a.t - b.t).filter((x, i, a) => !i || x.t !== a[i - 1].t); if (!tp.length || tp[0].t > 0) tp.unshift({ t: 0, bpm: tp[0]?.bpm ?? 90 });
  // la lista de compases sale de los inicios reales, así respeta anacrusas y compases irregulares
  const measures = mstart.map((t, i) => { let s = sigs[0], k = keys[0]; for (const x of sigs) if (x.t <= t) s = x; for (const x of keys) if (x.t <= t) k = x; return { t, len: (mstart[i + 1] ?? total) - t, num: s.num, den: s.den, key: k.key }; }).filter(m => m.len > 0);
  const title = doc.querySelector('work > work-title')?.textContent?.trim() || doc.querySelector('movement-title')?.textContent?.trim() || fallbackTitle;
  return { title, composer: Array.from(doc.querySelectorAll('creator')).find(c => c.getAttribute('type') === 'composer')?.textContent?.trim(), notes: sortNotes(quantize(res)), measures: measures.length ? measures : makeMeasures(total, sigs, keys, pickup), tempos: tp };
}
function unfold(ms: Element[]): number[] {
  const out: number[] = []; let start = 0, pass = 1, i = 0, guard = 0; const inf = ms.map(m => { const r = Array.from(m.querySelectorAll('barline repeat')).map(x => x.getAttribute('direction')), times = +(m.querySelector('barline repeat[direction="backward"]')?.getAttribute('times') ?? 2) || 2, en = Array.from(m.querySelectorAll('barline ending')); return { fwd: r.includes('forward'), back: r.includes('backward'), times, open: en.find(e => e.getAttribute('type') === 'start')?.getAttribute('number') ?? null, close: en.some(e => e.getAttribute('type') !== 'start') }; });
  const endOf: (string | null)[] = []; let cur: string | null = null; for (const x of inf) { if (x.open) cur = x.open; endOf.push(cur); if (x.close) cur = null; }
  while (i < ms.length && guard++ < 5000) {
    const x = inf[i]; if (x.fwd && start !== i) { start = i; pass = 1; }
    if (endOf[i] && !endOf[i]!.split(/[ ,]+/).includes(String(pass))) { i++; continue; }
    out.push(i);
    if (x.back && pass < x.times) { pass++; i = start; continue; }
    if (x.back) { start = i + 1; pass = 1; }
    i++;
  }
  return out;
}
