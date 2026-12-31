import { Detector, Evidence } from '../src/core/dsp/detector'; import { judge, Tolerance } from '../src/core/dsp/judge';
import { loadPiano, note, room, reseed, rnd, SR, Voice } from './banco-audio';
await loadPiano();
let nrun = 0;
type Ev = { at: number; exp: number[]; play: number[] };
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
function run(name: string, voice: Voice, evs: Ev[], o: any = {}, dur = 0.55, tol: Tolerance = 'normal') {
  const part = +(process.argv[3] ?? -1); if (part >= 0 && ++nrun % 2 !== part) return;
  const x = new Float32Array(Math.ceil((evs.at(-1)!.at + 1.5) * SR));
  for (const e of evs) for (const m of e.play) note(x, e.at + rnd() * (o.spread ?? 0.012), m, 0.25 + rnd() * 0.75, dur, voice, o.cents ?? 0);
  const y = room(x, o), d = new Detector(SR); d.log = []; const all: Evidence[] = [];
  const t0 = performance.now(); for (let i = 0; i < y.length; i += 512) all.push(...d.push(y.subarray(i, i + 512))); const cpu = (performance.now() - t0) / (y.length / SR * 1000);
  let hit1 = 0, hit2 = 0, uns = 0, fw = 0, noOn = 0, caught = 0, wrongN = 0, accepted = 0, rightN = 0; const bad: string[] = [];
  for (const e of evs) {
    const es = all.filter(v => v.time > e.at - 0.04 && v.time < e.at + Math.min(0.2, (evs[1].at - evs[0].at) * 0.65)), right = e.exp.every(m => e.play.includes(m)) && e.play.every(m => e.exp.includes(m));
    const got = new Set<number>(), got1 = new Set<number>(), wr = new Set<number>(); let unsure = false;
    for (const v of es) { const j = judge(v, e.exp, tol); j.hits.forEach(m => { got.add(m); if (v.stage === 1) got1.add(m); }); j.wrong.forEach(m => wr.add(m)); if (j.unsure.length) unsure = true; }
    const ok = e.exp.every(m => got.has(m));
    if (right) { rightN++; if (!es.length) noOn++; if (e.exp.every(m => got1.has(m))) hit1++; if (ok) hit2++; else if (!wr.size) uns++; if (wr.size) fw++; if (!ok || wr.size) bad.push(`${e.play}→${[...got]}${wr.size ? ' MAL ' + [...wr] : ''}${es.length ? '' : ' sin ataque'}`); }
    else { wrongN++; if (wr.size || !ok) caught++; if (ok && !wr.size) { accepted++; bad.push(`colado exp ${e.exp} toca ${e.play}`); } }
  }
  if (process.argv.includes('-f')) { const miss = evs.filter(e => !all.some(v => Math.abs(v.time - e.at) < 0.1)).slice(0, 12).map(e => { const h = (d as any).log.filter((l: any) => Math.abs(l[0] - e.at) < 0.06); const b = h.reduce((a: any, l: any) => l[1] > a[1] ? l : a, [0, 0, 0, 0]); return `${e.play}: flujo ${b[1].toFixed(3)} umbral ${b[2].toFixed(3)} dB ${b[3].toFixed(0)}`; }); console.log('   sin ataque:', miss.join(' | ')); }
  const p = (n: number, t: number) => t ? (100 * n / t).toFixed(1).padStart(5) + '%' : '   - ';
  console.log(name.padEnd(34), 'rápido', p(hit1, rightN), 'final', p(hit2, rightN), 'duda', p(uns, rightN), 'falso error', p(fw, rightN), 'sin ataque', noOn, '| errores cazados', p(caught, wrongN), 'cpu', (cpu * 100).toFixed(1) + '%');
  if (process.argv.includes('-v')) console.log('   ', bad.slice(0, 14).join(' | '));
}
const triads = [[0, 4, 7], [0, 3, 7], [0, 5, 9], [0, 3, 8], [0, 4, 9], [0, 5, 8]];
for (const voice of (process.argv[2] ? [process.argv[2]] : ['real', 'barato']) as Voice[]) {
  reseed(11); console.log('== ' + voice);
  const seq = (n: number, f: () => { exp: number[]; play: number[] }, gap = 0.5) => Array.from({ length: n }, (_, i) => ({ at: 0.6 + i * gap, ...f() }));
  const single = () => { const m = 36 + Math.floor(rnd() * 61); return { exp: [m], play: [m] }; };
  const chord = () => { const b = 48 + Math.floor(rnd() * 28), c = pick(triads).map(i => b + i); return { exp: c, play: c }; };
  run('notas sueltas 36-96', voice, seq(120, single));
  run('sueltas, ruido y sala fuertes', voice, seq(120, single), { snrDb: 26, reverb: 0.5, hp: 220 });
  run('sueltas desafinadas 12 cents', voice, seq(120, single), { cents: 12 });
  run('melodía rápida (6 notas/s) ligada', voice, seq(120, () => { const m = 55 + Math.floor(rnd() * 26); return { exp: [m], play: [m] }; }, 0.166), {}, 0.2);
  run('con pedal (todo resuena)', voice, seq(100, () => { const m = 48 + Math.floor(rnd() * 34); return { exp: [m], play: [m] }; }), {}, 2);
  run('tríadas', voice, seq(120, chord));
  run('tríadas ruido y sala', voice, seq(120, chord), { snrDb: 26, reverb: 0.5, hp: 220 });
  run('bajo + tríada', voice, seq(120, () => { const c = chord().exp, r = [c[0] % 12 + 36, ...c.map(m => m < 60 ? m + 12 : m)]; const u = [...new Set(r)]; return { exp: u, play: u }; }));
  run('dos manos (2 notas)', voice, seq(120, () => { const a = 40 + Math.floor(rnd() * 18), b = 60 + Math.floor(rnd() * 22); return { exp: [a, b], play: [a, b] }; }));
  run('ERROR tecla vecina', voice, seq(120, () => { const m = 40 + Math.floor(rnd() * 50); return { exp: [m], play: [m + pick([-2, -1, 1, 2])] }; }));
  run('ERROR octava', voice, seq(120, () => { const m = 50 + Math.floor(rnd() * 34); return { exp: [m], play: [m + pick([-12, 12])] }; }));
  run('ERROR falta nota en tríada', voice, seq(120, () => { const c = chord().exp, k = Math.floor(rnd() * 3); return { exp: c, play: c.filter((_, i) => i !== k) }; }));
  run('ERROR nota cambiada en tríada', voice, seq(120, () => { const c = chord().exp, k = Math.floor(rnd() * 3); return { exp: c, play: c.map((m, i) => i === k ? m + pick([-1, 1, 2, -2]) : m) }; }));
}
