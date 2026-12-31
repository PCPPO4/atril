/** Banco de pruebas: piano real (Salamander) y teclado barato sintético, con sala, ruido y altavoz pequeño. */
import fs from 'node:fs'; import path from 'node:path';
import { MPEGDecoder } from 'mpg123-decoder';
export const SR = 48000;
let seed = 7; export const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
export const reseed = (s: number) => { seed = s; };
const names: Record<string, number> = { C: 0, 'D#': 3, 'F#': 6, A: 9 };
const samples = new Map<number, Float32Array>();
export async function loadPiano() {
  if (samples.size) return;
  const dir = path.resolve('node_modules/@audio-samples/piano-mp3-velocity8/audio'), dec = new MPEGDecoder(); await dec.ready;
  for (const f of fs.readdirSync(dir)) {
    const m = f.match(/^([A-G]#?)(\d)v8/)!; const r = dec.decode(new Uint8Array(fs.readFileSync(path.join(dir, f)))); await dec.reset();
    let x = r.channelData[0]; const pk = x.reduce((a, v) => Math.max(a, Math.abs(v)), 0); let s = 0; while (Math.abs(x[s]) < pk * 0.02) s++;
    x = x.slice(Math.max(0, s - 40), s + SR * 4); (x as any).sr = r.sampleRate; samples.set(names[m[1]] + 12 * (+m[2] + 1), x);
  }
}
export type Voice = 'real' | 'barato';
/** Una nota: `vel` 0..1, `dur` en segundos. */
export function note(out: Float32Array, at: number, midi: number, vel: number, dur: number, voice: Voice, cents = 0) {
  const i0 = Math.round(at * SR), len = Math.round((dur + 0.25) * SR), rel = dur * SR;
  const env = (i: number) => (i < rel ? 1 : Math.exp(-(i - rel) / (0.06 * SR)));
  if (voice === 'real') {
    const k = [...samples.keys()].reduce((a, b) => (Math.abs(b - midi) < Math.abs(a - midi) ? b : a)), s = samples.get(k)!, ratio = 2 ** ((midi - k + cents / 100) / 12) * (((s as any).sr ?? SR) / SR);
    let lp = 0; const al = 0.25 + 0.75 * vel; const g = 1.6 * (0.15 + 0.85 * vel);
    for (let i = 0; i < len && i0 + i < out.length; i++) { const p = i * ratio, j = p | 0; if (j + 1 >= s.length) break; const v = s[j] + (s[j + 1] - s[j]) * (p - j); lp += (v - lp) * al; out[i0 + i] += lp * env(i) * g; }
  } else {
    const f0 = 440 * 2 ** ((midi - 69 + cents / 100) / 12), P = Math.min(14, Math.floor(9000 / f0)); const roll = 0.8 + rnd() * 0.9;
    for (let k = 1; k <= P; k++) {
      const amp = k ** -roll * (0.35 + rnd()) * 0.16 * (0.15 + 0.85 * vel), w = 2 * Math.PI * f0 * k * Math.sqrt(1 + 0.0002 * k * k) / SR, dec = (2.2 * 2 ** ((60 - midi) / 24)) / (1 + 0.25 * k) * SR, ph = rnd() * 6.28;
      for (let i = 0; i < len && i0 + i < out.length; i++) out[i0 + i] += amp * Math.sin(ph + w * i) * Math.exp(-i / dec) * env(i) * Math.min(1, i / 60);
    }
    for (let i = 0; i < 300 && i0 + i < out.length; i++) out[i0 + i] += (rnd() - 0.5) * 0.02 * vel * (1 - i / 300);
  }
}
/** Altavoz pequeño + sala + ruido de fondo. */
export function room(x: Float32Array, o: { snrDb?: number; reverb?: number; hp?: number; gain?: number } = {}) {
  const { snrDb = 38, reverb = 0.25, hp = 160, gain = 0.3 } = o; const y = new Float32Array(x.length);
  const a = Math.exp(-2 * Math.PI * hp / SR); let l1 = 0, p1 = 0, l2 = 0, p2 = 0;
  for (let i = 0; i < x.length; i++) { const v = hp ? (l1 = a * (l1 + x[i] - p1)) : x[i]; p1 = x[i]; const u = hp ? (l2 = a * (l2 + v - p2)) : v; p2 = v; y[i] = u; }
  if (reverb) { const taps = Array.from({ length: 40 }, () => ({ d: Math.floor((0.004 + rnd() * 0.25) * SR), g: 0 })); for (const t of taps) t.g = (rnd() < 0.5 ? -1 : 1) * reverb * 0.5 * Math.exp(-t.d / (0.09 * SR)); const dry = y.slice(); for (const t of taps) for (let i = t.d; i < y.length; i++) y[i] += dry[i - t.d] * t.g; }
  let pk = 0; for (const v of y) pk = Math.max(pk, Math.abs(v)); const ng = pk * 10 ** (-snrDb / 20); let pink = 0;
  for (let i = 0; i < y.length; i++) { pink = pink * 0.97 + (rnd() - 0.5) * 0.25; y[i] = (y[i] + ng * (pink + (rnd() - 0.5) * 0.4) * 1.5) * gain; }
  return y;
}
