import fs from 'node:fs'; import { loadPiano, note, room, reseed, SR, Voice } from './banco-audio';
/** Crea un WAV con notas de piano "grabadas" en una habitación, para simular el micrófono. */
export async function wav(file: string, notes: { at: number; midi: number; dur: number; vel?: number }[], voice: Voice = 'real', o = {}) {
  await loadPiano(); reseed(5); const x = new Float32Array(Math.ceil((Math.max(...notes.map(n => n.at + n.dur)) + 2) * SR)); for (const n of notes) note(x, n.at, n.midi, n.vel ?? 0.7, n.dur, voice); const y = room(x, o);
  const b = Buffer.alloc(44 + y.length * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + y.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(y.length * 2, 40);
  for (let i = 0; i < y.length; i++) b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(y[i] * 32767))), 44 + i * 2); fs.writeFileSync(file, b); return y.length / SR;
}
