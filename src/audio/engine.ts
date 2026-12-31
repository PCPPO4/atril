/** Un solo AudioContext para todo: su reloj es el de toda la app. */
let ctx: AudioContext | null = null, out: GainNode, comp: DynamicsCompressorNode; let buffers = new Map<number, AudioBuffer>(), loading: Promise<void> | null = null;
const live = new Set<{ stop: (t: number) => void; end: number }>();
export let soundUntil = 0;           // el micrófono ignora lo que suena por el altavoz
export function audio(): AudioContext {
  if (!ctx) {
    ctx = new (window.AudioContext ?? (window as any).webkitAudioContext)({ latencyHint: 'interactive' });
    out = ctx.createGain(); comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; out.connect(comp).connect(ctx.destination);
    session('playback');
  }
  return ctx;
}
export const now = () => ctx?.currentTime ?? performance.now() / 1000;
export function session(type: 'playback' | 'play-and-record') { try { const s = (navigator as any).audioSession; if (s) s.type = type; } catch { /* no disponible */ } }
/** iOS exige un toque para activar el sonido y lo suspende al cambiar de app. */
export async function unlock() { const c = audio(); if (c.state !== 'running') { try { await c.resume(); } catch { /* se reintenta en el próximo toque */ } } loadPiano(); }
if (typeof window !== 'undefined') { const f = () => { if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {}); }; window.addEventListener('pointerdown', f, true); document.addEventListener('visibilitychange', () => { if (!document.hidden) f(); }); }
export function setVolume(v: number) { audio(); out.gain.value = v; }
const NAMES = ['C1', 'Fs1', 'A1', 'C2', 'Ds2', 'Fs2', 'A2', 'C3', 'Ds3', 'Fs3', 'A3', 'C4', 'Ds4', 'Fs4', 'A4', 'C5', 'Ds5', 'Fs5', 'A5', 'C6', 'Ds6', 'Fs6', 'A6', 'C7', 'Fs7', 'C8'], PC: Record<string, number> = { C: 0, Ds: 3, Fs: 6, A: 9 };
export function loadPiano(): Promise<void> {
  if (loading) return loading; const c = audio();
  const one = async (n: string) => { const m = n.match(/^(\w+?)(\d)$/)!; try { const r = await fetch(`${import.meta.env.BASE_URL}sonidos/${n}.mp3`); if (!r.ok) return; const b = await c.decodeAudioData(await r.arrayBuffer()); buffers.set(PC[m[1]] + 12 * (+m[2] + 1), b); } catch { /* suena el sintetizador */ } };
  const order = [...NAMES].sort((a, b) => Math.abs(+a.slice(-1) - 4) - Math.abs(+b.slice(-1) - 4));
  loading = (async () => { for (let i = 0; i < order.length; i += 5) await Promise.all(order.slice(i, i + 5).map(one)); })(); return loading;
}
export function playNote(midi: number, t = now(), dur = 0.5, vel = 0.7, gain = 1) {
  const c = audio(); t = Math.max(t, c.currentTime); const g = c.createGain(); g.connect(out); let node: AudioScheduledSourceNode; const rel = 0.12;
  let k = -1; for (const b of buffers.keys()) if (k < 0 || Math.abs(b - midi) < Math.abs(k - midi)) k = b;
  if (k >= 0 && Math.abs(k - midi) <= 7) { const s = c.createBufferSource(); s.buffer = buffers.get(k)!; s.playbackRate.value = 2 ** ((midi - k) / 12); const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1200 + 11000 * vel * vel; s.connect(f).connect(g); node = s; g.gain.setValueAtTime(vel * 1.5 * gain, t); }
  else { const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = 440 * 2 ** ((midi - 69) / 12); o.connect(g); node = o; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vel * 0.35 * gain, t + 0.006); g.gain.exponentialRampToValueAtTime(0.02 * vel * gain, t + Math.max(0.3, dur)); }
  const e = t + dur; g.gain.setTargetAtTime(0, e, rel / 3); node.start(t); node.stop(e + rel * 2);
  const h = { end: e, stop: (w: number) => { g.gain.cancelScheduledValues(w); g.gain.setTargetAtTime(0, w, 0.02); try { node.stop(w + 0.15); } catch { /* ya parado */ } } }; live.add(h); node.onended = () => live.delete(h); soundUntil = Math.max(soundUntil, e + 0.25);
}
export function stopAll() { const t = now(); if (!live.size) { soundUntil = Math.min(soundUntil, t); return; } for (const h of live) h.stop(t); live.clear(); soundUntil = t + 0.25; }
let noise: AudioBuffer | null = null;
const noiseBuf = () => { const c = audio(); if (!noise) { noise = c.createBuffer(1, c.sampleRate, c.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; } return noise; };
function track(node: AudioScheduledSourceNode, g: GainNode, end: number) { const h = { end, stop: (w: number) => { g.gain.cancelScheduledValues(w); g.gain.setValueAtTime(0, w); try { node.stop(w + 0.01); } catch { /* ya parado */ } } }; live.add(h); node.onended = () => live.delete(h); }
export function click(t: number, strong = false, gain = 0.5) { const c = audio(), o = c.createOscillator(), g = c.createGain(); o.frequency.value = strong ? 1568 : 1046; g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05); o.connect(g).connect(out); o.start(t); o.stop(t + 0.06); track(o, g, t + 0.06); soundUntil = Math.max(soundUntil, t + 0.1); }
export function drum(kind: 'bombo' | 'caja' | 'plato', t: number, v = 0.5) {
  const c = audio(), g = c.createGain(); g.connect(out);
  if (kind === 'bombo') { const o = c.createOscillator(); o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25); o.connect(g); o.start(t); o.stop(t + 0.26); track(o, g, t + 0.26); }
  else { const s = c.createBufferSource(), f = c.createBiquadFilter(), d = kind === 'caja' ? 0.16 : 0.05; s.buffer = noiseBuf(); f.type = kind === 'caja' ? 'bandpass' : 'highpass'; f.frequency.value = kind === 'caja' ? 1900 : 7500; g.gain.setValueAtTime(v * (kind === 'caja' ? 0.6 : 0.25), t); g.gain.exponentialRampToValueAtTime(0.001, t + d); s.connect(f).connect(g); s.start(t); s.stop(t + d + 0.01); track(s, g, t + d); }
  soundUntil = Math.max(soundUntil, t + 0.3);
}
