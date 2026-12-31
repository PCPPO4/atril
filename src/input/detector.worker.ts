import { Detector, DetectorOptions, Evidence } from '../core/dsp/detector';
let det: Detector | null = null, off = 0, total = 0, sr = 48000, opt: DetectorOptions = {}, peak = 0, k = 0;
export type ToWorker = { type: 'init'; sr: number; opt: DetectorOptions } | { type: 'opt'; opt: DetectorOptions } | { type: 'audio'; frame: number; x: Float32Array };
export type FromWorker = { type: 'ev'; ev: Evidence } | { type: 'level'; db: number };
onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === 'init') { sr = m.sr; opt = m.opt; det = new Detector(sr, opt); total = 0; off = -1; return; }
  if (m.type === 'opt') { opt = { ...opt, ...m.opt }; det?.configure(opt); return; }
  if (!det) return;
  if (off < 0 || Math.abs(m.frame - off - total) > 64) { if (off >= 0) det = new Detector(sr, opt); total = 0; off = m.frame; }   // hubo un corte: se empieza de cero
  total += m.x.length; const evs = det.push(m.x);
  for (const ev of evs) { ev.time += off / sr; ev.id += off * 1000; postMessage({ type: 'ev', ev } satisfies FromWorker); }
  peak = Math.max(peak, det.level); if (++k % 6 === 0) { postMessage({ type: 'level', db: peak } satisfies FromWorker); peak = -120; }
};
