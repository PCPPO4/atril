import { Fft } from './fft';

/**
 * Detector de notas de piano pensado para "comprobar", no para transcribir.
 * 1. Encuentra el ataque (flujo espectral).
 * 2. Resta al espectro posterior lo que ya sonaba antes: queda solo la energía nueva.
 * 3. Explica esa energía con plantillas armónicas (mínimos cuadrados no negativos).
 * El resultado es evidencia por nota; quien decide bien/mal/duda es `judge`.
 */
export const LOW = 28, HIGH = 103, COUNT = HIGH - LOW + 1;
const PARTIALS = 12;
const POW = 0.6;                     // compresión de magnitud
export const midiToHz = (m: number, a4 = 440) => a4 * 2 ** ((m - 69) / 12);

export interface Evidence {
  time: number;                      // segundos del ataque en el reloj de audio
  stage: 1 | 2;                      // 1 = rápida, 2 = confirmación con ventana larga
  id: number;                        // mismo id para las dos etapas del mismo ataque
  act: Float32Array;                 // activación relativa por nota (0..1), índice = midi - LOW
  sup: Float32Array;                 // proporción de armónicos realmente presentes
  odd: Float32Array;                 // parte de la energía en armónicos impares (distingue octavas)
  fit: number;                       // 0..1, cuánto del sonido se explica como piano
  level: number;                     // dB del ataque
  gain: number;                      // 0..1, parte de la energía que es nueva
  first?: Float32Array;              // en la etapa 2, la activación que dio la etapa 1
  drop?: number;                     // en la etapa 2, dB que cae el sonido en la primera décima: un golpe se apaga, una tecla no
}
/** Perfil de timbre medido en la calibración: amplitud relativa de cada armónico. */
export interface ToneProfile { midi: number; partials: number[] }
export interface DetectorOptions { a4?: number; profiles?: ToneProfile[]; noiseDb?: number; sensitivity?: number }

interface Template { note: number; bins: Int32Array; w: Float32Array; }

export class Detector {
  private ring: Float32Array; private mask: number; private total = 0;
  private hop: number; private nextHop: number;
  private fluxFft: Fft; private fluxOld: Float32Array[]; private fluxTmp: Float32Array; private fluxPos = 0; private fluxCur: Float32Array; private fluxHist: number[] = []; private fluxBins: number;
  private short: Fft; private long: Fft; private tShort: Template[] = []; private tLong: Template[] = [];
  private lastOnset = -1e9; private pend: { at: number; stage: 1 | 2; id: number; pre: number }[] = []; private ids = 0;
  private f1 = 0; private f2 = 0; private f1At = 0;
  private noise = 1e-5; level = -100;
  private opt: DetectorOptions;
  log?: number[][];                  // solo para el banco de pruebas
  private N1: number; private N2: number;

  constructor(readonly sr: number, opt: DetectorOptions = {}) {
    this.opt = opt;
    const k = sr > 60000 ? 2 : 1;
    this.N1 = 4096 * k; this.N2 = 8192 * k; this.hop = 256 * k;
    this.ring = new Float32Array(65536 * k); this.mask = this.ring.length - 1; this.nextHop = 2048 * k;
    this.fluxFft = new Fft(1024 * k); this.fluxBins = Math.floor(6000 / (sr / (1024 * k)));
    this.fluxOld = [0, 1, 2].map(() => new Float32Array(this.fluxBins)); this.fluxTmp = new Float32Array(this.fluxBins); this.fluxCur = new Float32Array(this.fluxBins);
    this.short = new Fft(this.N1); this.long = new Fft(this.N2);
    this.configure(opt);
  }
  configure(opt: DetectorOptions) {
    this.opt = { ...this.opt, ...opt };
    this.tShort = this.build(this.N1); this.tLong = this.build(this.N2);
  }

  /** Amplitudes de armónicos por defecto en tres variantes; con calibración se añade la real. */
  private shapes(midi: number): number[][] {
    const out: number[][] = [];
    const roll = midi < 52 ? [0.5, 1.1] : midi < 72 ? [0.9, 1.7] : [1.4, 2.4];
    for (const r of roll) out.push(Array.from({ length: PARTIALS }, (_, i) => (i + 1) ** -r));
    if (midi < 60) out.push(Array.from({ length: PARTIALS }, (_, i) => (i === 0 ? 0.15 : (i + 1) ** -0.8))); // altavoz pequeño: fundamental débil
    const p = this.opt.profiles;
    if (p?.length) {
      const s = [...p].sort((a, b) => Math.abs(a.midi - midi) - Math.abs(b.midi - midi)).slice(0, 2);
      if (Math.abs(s[0].midi - midi) <= 7) {
        const d0 = Math.abs(s[0].midi - midi) + 0.5, d1 = s[1] ? Math.abs(s[1].midi - midi) + 0.5 : 1e9, w = d1 / (d0 + d1);
        out.push(s[0].partials.map((v, i) => v * w + (s[1]?.partials[i] ?? 0) * (1 - w)));
      }
    }
    return out;
  }
  private build(N: number): Template[] {
    const res: Template[] = [], df = this.sr / N, max = Math.floor(5500 / df), a4 = this.opt.a4 ?? 440;
    for (let n = 0; n < COUNT; n++) {
      const midi = n + LOW, f0 = midiToHz(midi, a4), B = 0.00012 * 2 ** ((midi - 48) / 14);
      for (const shape of this.shapes(midi)) {
        const m = new Map<number, number>();
        shape.forEach((amp, i) => {
          const k = i + 1, f = k * f0 * Math.sqrt(1 + B * k * k), c = f / df;
          if (c > max - 3) return;
          for (let b = Math.floor(c) - 2; b <= Math.floor(c) + 3; b++) {
            const d = b - c, ad = Math.abs(d); if (ad >= 2) continue;
            const h = ad < 1e-6 ? 1 : Math.abs(ad - 1) < 1e-6 ? 0.5 : Math.sin(Math.PI * d) / (Math.PI * d * (1 - d * d)); // lóbulo de Hann
            m.set(b, (m.get(b) ?? 0) + amp * Math.abs(h));
          }
        });
        const bins = Int32Array.from(m.keys()), w = Float32Array.from(m.values(), v => v ** POW);
        const e = Math.hypot(...w) || 1; for (let i = 0; i < w.length; i++) w[i] /= e;
        res.push({ note: n, bins, w });
      }
    }
    return res;
  }

  /** Añade audio. Devuelve la evidencia que haya quedado lista. */
  push(x: Float32Array): Evidence[] {
    const out: Evidence[] = [];
    for (let i = 0; i < x.length; i++) {
      this.ring[this.total++ & this.mask] = x[i];
      if (this.total === this.nextHop) { this.nextHop += this.hop; this.step(out); }
    }
    return out;
  }
  private step(out: Evidence[]) {
    const { ring, mask, fluxFft, fluxBins } = this, n = fluxFft.size, base = this.total - n;
    const cur = this.fluxCur; fluxFft.magnitude(i => ring[(base + i) & mask], cur);
    let e = 0, flux = 0, act = 1;
    // SuperFlux: compara con el espectro de hace 3 pasos ensanchado una casilla; el ruido no cuenta
    const g = 1 / (this.noise * 10 + 1e-6), old = this.fluxOld[this.fluxPos % 3], lg = this.fluxTmp; this.fluxPos++;
    for (let k = 0; k < fluxBins; k++) { e += k ? cur[k] * cur[k] : 0; lg[k] = Math.log1p(cur[k] * g); }
    for (let k = 1; k < fluxBins - 1; k++) {
      const d = lg[k] - Math.max(old[k - 1], old[k], old[k + 1]); if (d > 0) flux += d;
      act += Math.min(1, lg[k]);
    }
    old.set(lg); flux = (flux / Math.sqrt(act)) * Math.sqrt(fluxBins);
    flux /= fluxBins;
    const rms = Math.sqrt(e / 2); this.level = 20 * Math.log10(rms + 1e-9);
    if (this.level > -115 && this.floor === null) this.floor = Math.min(-55, this.level); else if (this.level > -115 && this.floor !== null) this.floor += (this.level - this.floor) * (this.level < this.floor ? 0.05 : 0.0001); if (this.floor !== null && this.floor > -45) this.floor = -45;
    const mean = rms / Math.sqrt(fluxBins);
    this.noise += (mean - this.noise) * (mean < this.noise ? 0.05 : 0.0006);
    const h = this.fluxHist, sorted = [...h].sort((a, b) => a - b), med = sorted.length ? sorted[sorted.length >> 1] : 0;
    h.push(flux); if (h.length > 40) h.shift();
    const thr = Math.max(0.024, med * 1.5 + 0.012) / (this.opt.sensitivity ?? 1);
    if (this.log) this.log.push([(this.total - n / 2) / this.sr, flux, thr, this.level]);
    // pico local: el hop anterior supera umbral y a sus vecinos
    if (this.f1 > thr && this.f1 >= flux && this.f1 > this.f2 && this.level > Math.max(this.opt.noiseDb ?? -75, (this.floor ?? -90) + 7)) {
      const at = this.f1At;
      if (at - this.lastOnset > this.sr * 0.055) {
        this.lastOnset = at; const id = ++this.ids;
        const pre = at - this.hop;
        this.pend.push({ at, stage: 1, id, pre }, { at, stage: 2, id, pre });
      }
    }
    this.f2 = this.f1; this.f1 = flux; this.f1At = this.total - n / 2 - this.hop / 2;
    while (true) {
      const i = this.pend.findIndex(p => this.total >= p.at + (p.stage === 1 ? this.N1 : this.N2) + this.hop);
      if (i < 0) break;
      const [p] = this.pend.splice(i, 1);
      const ev = this.analyse(p.at, p.stage, p.id, p.pre);
      if (p.stage === 1) { this.lastFirst = { id: p.id, act: ev.act }; } else { if (this.lastFirst?.id === p.id) ev.first = this.lastFirst.act; ev.drop = this.energy(p.at + 0.008 * this.sr, 0.04) - this.energy(p.at + 0.115 * this.sr, 0.05); }
      const rise = p.stage === 1 ? this.energy(p.at + 0.05 * this.sr, 0.03) - this.energy(p.at + 0.008 * this.sr, 0.025) : -ev.drop!;
      if (ev.gain > 0.06 && rise < 9) out.push(ev);            // sin energía nueva no hubo ataque; si crece después, el ataque bueno es otro
    }
  }

  private floor: number | null = null;      // ruido de fondo de la habitación, en dB
  private lastFirst: { id: number; act: Float32Array } | null = null;
  private energy(at: number, len: number) { const n = Math.round(len * this.sr), o = Math.round(at); let e = 1e-12; for (let i = 0; i < n; i++) e += this.ring[(o + i) & this.mask] ** 2; return 10 * Math.log10(e / n); }

  private analyse(at: number, stage: 1 | 2, id: number, pre: number): Evidence {
    const fft = stage === 1 ? this.short : this.long, N = fft.size, tpl = stage === 1 ? this.tShort : this.tLong;
    const df = this.sr / N, M = Math.floor(5500 / df), { ring, mask } = this;
    const post = fft.magnitude(i => ring[(at + this.hop + i) & mask], new Float32Array(M));
    const before = fft.magnitude(i => { const p = pre - N + i; return p < 0 ? 0 : ring[p & mask]; }, new Float32Array(M));
    // energía nueva = después - lo que quedaba sonando (con margen por batidos)
    const y = new Float32Array(M); let tot = 0, full = 1e-12, fresh = 0, prev = 0;
    const lo = Math.floor(36 / df);
    for (let k = lo; k < M; k++) {
      const v = Math.sqrt(Math.max(0, post[k] ** 2 - 1.1 * before[k] ** 2)) - this.noise * 0.6;
      full += post[k] ** 2; prev += before[k] ** 2; if (v > 0) fresh += v * v;
      y[k] = v > 0 ? v ** POW : 0; tot += y[k] * y[k];
    }
    const T = tpl.length, a = new Float32Array(T).fill(0), num = new Float32Array(T);
    for (let t = 0; t < T; t++) { let s = 0; const { bins, w } = tpl[t]; for (let i = 0; i < bins.length; i++) s += y[bins[i]] * w[i]; num[t] = s; a[t] = s * 0.3; }
    const r = new Float32Array(M);
    for (let it = 0; it < 45; it++) {
      r.fill(1e-9);
      for (let t = 0; t < T; t++) { const v = a[t]; if (v < 1e-7) continue; const { bins, w } = tpl[t]; for (let i = 0; i < bins.length; i++) r[bins[i]] += v * w[i]; }
      for (let t = 0; t < T; t++) { if (a[t] < 1e-7) { a[t] = 0; continue; } let d = 0; const { bins, w } = tpl[t]; for (let i = 0; i < bins.length; i++) d += r[bins[i]] * w[i]; a[t] *= num[t] / (d + 1e-9); }
    }
    let res = 0; for (let k = lo; k < M; k++) res += (y[k] - r[k]) ** 2;
    const act = new Float32Array(COUNT); for (let t = 0; t < T; t++) act[tpl[t].note] += a[t];
    let mx = 1e-9; for (const v of act) if (v > mx) mx = v;
    // presencia real de cada armónico
    const sup = new Float32Array(COUNT), odd = new Float32Array(COUNT), sorted = Array.from(y.subarray(lo)).sort((p, q) => p - q);
    const bg = sorted[Math.floor(sorted.length * 0.6)], ymax = sorted[sorted.length - 1] || 1, need = Math.max(bg * 1.8, ymax * 0.06);
    for (let n = 0; n < COUNT; n++) {
      const f0 = midiToHz(n + LOW, this.opt.a4 ?? 440); let ok = 0, all = 0, od = 0, ev = 1e-9;
      for (let k = 1; k <= 6; k++) {
        const c = Math.round((k * f0 * Math.sqrt(1 + 0.00012 * 2 ** ((n + LOW - 48) / 14) * k * k)) / df); if (c >= M - 2) break;
        const wt = k === 1 && n + LOW >= 76 ? 3 : k <= 3 ? 1 : 0.5; all += wt;
        const w = 1 + Math.floor(c * 0.006); let v = 0; for (let j = c - w; j <= c + w; j++) if (y[j] > v) v = y[j]; if (v > need) ok += wt; if (k & 1) od += v; else ev += v;
      }
      sup[n] = all ? ok / all : 0; odd[n] = od / (od + ev); act[n] /= mx;
    }
    return { time: at / this.sr, stage, id, act, sup, odd, fit: tot > 0 ? Math.max(0, 1 - res / tot) : 0, level: this.level, gain: fresh / (full + prev * 0.5) };
  }

  /** Mide los armónicos de una nota aislada (calibración). Devuelve también la desafinación en cents. */
  static measure(x: Float32Array, sr: number, midi: number): { profile: ToneProfile; cents: number; clarity: number } {
    const N = 16384, fft = new Fft(N), len = Math.min(N, x.length), m = fft.magnitude(i => (i < len ? x[i] : 0), new Float32Array(N / 2));
    const f0 = midiToHz(midi), df = sr / N; const partials: number[] = []; let cs = 0, cw = 0, on = 0, sum = 0;
    for (let k = 40 / df | 0; k < 5500 / df; k++) sum += m[k] ** 2;
    for (let k = 1; k <= PARTIALS; k++) {
      const c = k * f0 / df, w = Math.max(2, c * 0.02); let b = 0, bi = 0;
      if (c + w >= m.length) { partials.push(0); continue; }
      for (let j = Math.floor(c - w); j <= c + w; j++) if (m[j] > b) { b = m[j]; bi = j; }
      const l = m[bi - 1], r = m[bi + 1], d = (r - l) / (2 * (2 * b - l - r) + 1e-12);
      partials.push(b); if (k <= 3) { const ct = 1200 * Math.log2(((bi + d) * df) / (k * f0)); cs += ct * b; cw += b; }
      for (let j = bi - 3; j <= bi + 3; j++) on += (m[j] ?? 0) ** 2;
    }
    const mx = Math.max(...partials, 1e-9);
    return { profile: { midi, partials: partials.map(p => p / mx) }, cents: cw ? cs / cw : 0, clarity: sum ? Math.min(1, on / sum) : 0 };
  }
}
