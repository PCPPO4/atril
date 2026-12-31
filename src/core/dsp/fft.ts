/** FFT real radix-2 con ventana de Hann. Devuelve magnitudes normalizadas. */
export class Fft {
  readonly bins: number;
  private cos: Float64Array; private sin: Float64Array; private rev: Uint32Array;
  private re: Float64Array; private im: Float64Array; private win: Float64Array; private norm: number;
  constructor(readonly size: number, readonly winLen = size) {
    this.bins = size / 2;
    this.cos = new Float64Array(size / 2); this.sin = new Float64Array(size / 2);
    for (let i = 0; i < size / 2; i++) { this.cos[i] = Math.cos((2 * Math.PI * i) / size); this.sin[i] = Math.sin((2 * Math.PI * i) / size); }
    this.rev = new Uint32Array(size);
    const bits = Math.log2(size);
    for (let i = 0; i < size; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); this.rev[i] = r; }
    this.re = new Float64Array(size); this.im = new Float64Array(size);
    this.win = new Float64Array(winLen); let s = 0;
    for (let i = 0; i < winLen; i++) { this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / winLen); s += this.win[i]; }
    this.norm = 2 / s;
  }
  /** `get(i)` entrega la muestra i-ésima de la ventana. */
  magnitude(get: (i: number) => number, out: Float32Array): Float32Array {
    const { size: n, re, im, rev, cos, sin, win, winLen } = this;
    for (let i = 0; i < n; i++) { re[rev[i]] = i < winLen ? get(i) * win[i] : 0; im[i] = 0; }
    for (let half = 1; half < n; half <<= 1) {
      const step = n / (half << 1);
      for (let i = 0; i < n; i += half << 1) {
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const a = i + j, b = a + half, c = cos[k], s = sin[k];
          const tr = re[b] * c + im[b] * s, ti = im[b] * c - re[b] * s;
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        }
      }
    }
    for (let k = 0; k < out.length && k < this.bins; k++) out[k] = Math.hypot(re[k], im[k]) * this.norm;
    return out;
  }
}
