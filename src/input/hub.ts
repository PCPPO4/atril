import type { Evidence, DetectorOptions } from '../core/dsp/detector';
import type { FromWorker, ToWorker } from './detector.worker';
import { audio, now, playNote, session, soundUntil, unlock } from '../audio/engine';
import { store } from '../store';

export type PlayEvent = { kind: 'evidence'; ev: Evidence; time: number } | { kind: 'on'; midi: number; time: number; vel: number; source: 'midi' | 'screen' } | { kind: 'off'; midi: number; time: number; source: 'midi' | 'screen' };
type Fn = (e: PlayEvent) => void;
const subs = new Set<Fn>(), stateSubs = new Set<() => void>(), pcmSubs = new Set<(x: Float32Array, frame: number) => void>();
export const inputs = {
  mic: 'off' as 'off' | 'asking' | 'on' | 'denied' | 'error', micError: '', level: -120, midi: [] as string[], midiSupported: typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator, settings: null as MediaTrackSettings | null, headphones: false,
};
let stream: MediaStream | null = null, worker: Worker | null = null, node: AudioWorkletNode | null = null, src: MediaStreamAudioSourceNode | null = null, moduleReady: Promise<void> | null = null, starting: Promise<boolean> | null = null;
const changed = () => stateSubs.forEach(f => f());
export const onInput = (f: Fn) => { subs.add(f); return () => { subs.delete(f); }; };
export const onInputState = (f: () => void) => { stateSubs.add(f); return () => { stateSubs.delete(f); }; };
export const onPcm = (f: (x: Float32Array, frame: number) => void) => { pcmSubs.add(f); return () => { pcmSubs.delete(f); }; };
const send = (e: PlayEvent) => subs.forEach(f => f(e));
export const micStream = () => stream;
const opts = (): DetectorOptions => { const c = store.get().calib; return { profiles: c?.profiles, a4: c?.a4 ?? 440, noiseDb: c ? Math.min(-45, c.noiseDb + 5) : -75, sensitivity: { baja: 0.75, normal: 1, alta: 1.35 }[store.get().settings.sensitivity] }; };
export function refreshDetector() { worker?.postMessage({ type: 'opt', opt: opts() } satisfies ToWorker); }

export function startMic(): Promise<boolean> { return (starting ??= doStart().finally(() => { starting = null; })); }
async function doStart(): Promise<boolean> {
  if (inputs.mic === 'on' && stream?.getAudioTracks()[0]?.readyState === 'live') { await unlock(); return true; }
  stopMic(); inputs.mic = 'asking'; inputs.micError = ''; changed();
  if (!navigator.mediaDevices?.getUserMedia) { inputs.mic = 'error'; inputs.micError = window.isSecureContext ? 'Este navegador no permite usar el micrófono.' : 'El micrófono solo funciona con una dirección que empiece por https.'; changed(); return false; }
  try {
    session('play-and-record');
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
    const c = audio(); await c.resume(); moduleReady ??= c.audioWorklet.addModule(`${import.meta.env.BASE_URL}captura.js`); await moduleReady;
    const tr = stream.getAudioTracks()[0]; inputs.settings = tr.getSettings();
    tr.onended = () => { inputs.mic = 'off'; inputs.micError = 'El sistema ha cortado el micrófono. Tócalo para volver a activarlo.'; changed(); };
    worker = new Worker(new URL('./detector.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<FromWorker>) => {
      if (e.data.type === 'level') { inputs.level = e.data.db; changed(); return; }
      const ev = e.data.ev; if (!inputs.headphones && ev.time < soundUntil) return;       // era nuestro propio altavoz
      send({ kind: 'evidence', ev, time: ev.time - (store.get().calib?.latency ?? 0.02) });
    };
    worker.postMessage({ type: 'init', sr: c.sampleRate, opt: opts() } satisfies ToWorker);
    src = c.createMediaStreamSource(stream); node = new AudioWorkletNode(c, 'captura', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1 });
    node.port.onmessage = e => { const { frame, x } = e.data; pcmSubs.forEach(f => f(x.slice(), frame)); worker?.postMessage({ type: 'audio', frame, x } satisfies ToWorker, [x.buffer]); };
    const mute = c.createGain(); mute.gain.value = 0; src.connect(node); node.connect(mute).connect(c.destination);   // Safari solo procesa nodos conectados a la salida
    inputs.mic = 'on'; changed(); return true;
  } catch (e: any) {
    stopMic(); const n = e?.name; inputs.mic = n === 'NotAllowedError' ? 'denied' : 'error'; inputs.micError = n === 'NotAllowedError' ? 'No hay permiso para el micrófono. En iPad: Ajustes, Apps, Safari, Micrófono, Permitir. Después vuelve a abrir la app.' : n === 'NotFoundError' ? 'No se encuentra ningún micrófono.' : 'No se ha podido abrir el micrófono. Cierra otras apps que lo usen y prueba otra vez.'; changed(); return false;
  }
}
export function stopMic() { node?.port.close(); node?.disconnect(); src?.disconnect(); worker?.terminate(); stream?.getTracks().forEach(t => t.stop()); node = null; src = null; worker = null; stream = null; if (inputs.mic === 'on') { inputs.mic = 'off'; session('playback'); } changed(); }

let access: any = null;
export async function startMidi(): Promise<boolean> {
  if (!inputs.midiSupported) return false;
  try { access ??= await (navigator as any).requestMIDIAccess(); } catch { return false; }
  const bind = () => { inputs.midi = []; for (const i of access.inputs.values()) { if (i.state === 'disconnected') continue; inputs.midi.push(i.name ?? 'Teclado MIDI'); i.onmidimessage = (e: any) => { const [s, m, v] = e.data, t = now() - Math.max(0, (performance.now() - e.timeStamp) / 1000); if ((s & 0xf0) === 0x90 && v > 0) send({ kind: 'on', midi: m, time: t, vel: v / 127, source: 'midi' }); else if ((s & 0xf0) === 0x80 || (s & 0xf0) === 0x90) send({ kind: 'off', midi: m, time: t, source: 'midi' }); }; } changed(); };
  access.onstatechange = bind; bind(); return inputs.midi.length > 0;
}
export function screenKey(midi: number, down: boolean) { if (down) { unlock(); playNote(midi, now(), 0.9, 0.7); send({ kind: 'on', midi, time: now(), vel: 0.7, source: 'screen' }); } else send({ kind: 'off', midi, time: now(), source: 'screen' }); }
/** ¿Hay alguna entrada real que permita evaluar? */
export const canHear = () => inputs.mic === 'on' || inputs.midi.length > 0;
