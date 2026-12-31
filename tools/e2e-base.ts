import { chromium, webkit, Page } from 'playwright'; import fs from 'node:fs';
export const URL0 = process.env.ATRIL ?? 'https://localhost:8443/'; export const SHOT = process.env.SHOT ?? '.';
/** Abre la app con un micrófono simulado. `__sonar(b64)` hace que el "micrófono" oiga un WAV y devuelve la hora de inicio. */
export async function open(engine: 'chrome' | 'webkit' = 'chrome', viewport = { width: 1180, height: 820 }, opt: any = {}) {
  const b = engine === 'webkit' ? await webkit.launch() : await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] }), c = await b.newContext({ ignoreHTTPSErrors: true, viewport, deviceScaleFactor: opt.scale ?? 1, colorScheme: opt.dark ? 'dark' : 'light', hasTouch: engine === 'webkit', serviceWorkers: 'block' });
  await c.addInitScript('window.__name = f => f; if (!window.AudioContext) { const n = () => new Proxy(function () {}, { get: (t, k) => k === "then" ? undefined : k === Symbol.toPrimitive ? () => 0 : n(), apply: () => n(), set: () => true }); window.AudioContext = function () { const t0 = performance.now(); return { state: "running", sampleRate: 48000, get currentTime() { return (performance.now() - t0) / 1000; }, resume: async () => {}, decodeAudioData: async () => { throw 1; }, createGain: n, createDynamicsCompressor: n, createOscillator: n, createBufferSource: n, createBiquadFilter: n, createBuffer: n, destination: n() }; }; }');
  await c.addInitScript(() => {
    let ctx: AudioContext, dst: MediaStreamAudioDestinationNode; const boot = () => { if (!ctx) { ctx = new AudioContext(); dst = ctx.createMediaStreamDestination(); const o = ctx.createConstantSource(); const g = ctx.createGain(); g.gain.value = 0; o.connect(g).connect(dst); o.start(); } };
    const gum = async () => { boot(); await ctx.resume(); return dst.stream.clone(); }; if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: {} }); Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: gum, configurable: true });
    (window as any).__sonar = async (b64: string) => { boot(); await ctx.resume(); const r = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), a = await ctx.decodeAudioData(r.buffer), s = ctx.createBufferSource(); s.buffer = a; s.connect(dst); s.start(); return a.duration; };
  });
  const p = await c.newPage(); const errs: string[] = []; p.on('pageerror', e => { errs.push(e.message); console.log('ERROR DE PÁGINA', e.message.slice(0, 300)); }); p.on('console', m => { if (m.type() === 'error') { errs.push(m.text()); console.log('consola:', m.text().slice(0, 300)); } });
  return { b, c, p, errs };
}
export const sonar = (p: Page, f: string) => p.evaluate(b => (window as any).__sonar(b), fs.readFileSync(f).toString('base64'));
