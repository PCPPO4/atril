import { ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Hand, Note, Score, beatLen, noteName, secToTick, slice, tickToSec, endOf, barAt } from '../core/score/model';
import { withFingering } from '../core/score/fingering'; import { Mode, NoteState, Out, PassResult, Practice as Engine, isTimed } from '../core/matcher/practice';
import { ScoreHandle, ScoreView } from './ScoreView'; import { Fall, FallHandle, Keyboard, KeyboardHandle, KeyMark, fitGeo } from './Piano'; import { Dialog, Icon, MicChip, MicError, Seg, pct, useInputs, useWake } from './bits';
import { store, useStore } from '../store'; import { canHear, inputs, onInput, startMic, startMidi } from '../input/hub'; import { click, now, playNote, setVolume, stopAll, unlock } from '../audio/engine'; import { learnFrom } from '../core/coach/skills';

export interface RunConfig { key: string; bars: [number, number]; hands: 'both' | Hand; rate: number; mode: Mode }
export const MODES: [Mode, string, string][] = [['escuchar', 'Escuchar', 'La app toca y tú sigues la partitura'], ['aprender', 'Aprender', 'Te espera, vuelve atrás y ajusta el tempo según lo que falles'], ['esperar', 'Esperar', 'Se para en cada nota hasta que la toques'], ['volver', 'Volver atrás', 'Cada fallo te devuelve al compás o al fragmento'], ['ritmo', 'Ritmo', 'Solo cuenta cuándo tocas; vale cualquier tecla'], ['tempo', 'A tempo', 'No se detiene; ves los errores al final'], ['memoria', 'Memoria', 'Va ocultando la partitura cada vez que te sale'], ['vista', 'Primera vista', 'Una sola pasada, sin parar ni repetir'], ['concierto', 'Concierto', 'De principio a fin, sin ayudas y grabado']];
export const modeName = (m: Mode) => MODES.find(x => x[0] === m)![1];
export function autoView(): 'A' | 'B' | 'C' | 'D' { const s = store.get(); if (s.settings.view !== 'auto') return s.settings.view; const n = Object.values(s.lessons).filter(l => l.done).length; return n < 5 ? 'A' : n < 18 ? 'B' : n < 36 ? 'C' : 'D'; }
interface Props { score: Score; title: string; sub?: string; config: RunConfig; onPass?: (r: PassResult | null, seconds: number) => string | void; onExit: () => void; onConfig?: (c: Partial<RunConfig>) => void; menu?: ReactNode; extra?: ReactNode; intro?: ReactNode; view?: 'A' | 'B' | 'C' | 'D'; auto?: boolean; card?: ReactNode; onSuggest?: (what: 'separar' | 'reducir', bar: number) => void; pauseMs?: number }

export function PracticeScreen({ score, title, sub, config, onPass, onExit, onConfig, menu, extra, intro, view: forced, auto = true, card, onSuggest, pauseMs = 1700 }: Props) {
  const st = useStore(s => s.settings), io = useInputs(), [started, setStarted] = useState(false), [paused, setPaused] = useState(false), [msg, setMsg] = useState(''), [offer, setOffer] = useState(false), [count, setCount] = useState(0), [beat, setBeat] = useState(-1), [opts, setOpts] = useState(false), [rate, setRate] = useState(config.rate), [sugg, setSugg] = useState<{ what: 'separar' | 'reducir'; bar: number } | null>(null), [fing, setFing] = useState(false), [ended, setEnded] = useState(false);
  const full = useMemo(() => withFingering(score), [score]), piece = useMemo(() => slice(full, config.bars[0], config.bars[1]), [full, config.bars[0], config.bars[1]]);
  const [wd, setWd] = useState(innerWidth), [low, setLow] = useState(innerHeight < 480); useEffect(() => { const f = () => { setWd(innerWidth); setLow(innerHeight < 480); }; addEventListener('resize', f); return () => removeEventListener('resize', f); }, []); useWake(started && st.wake);
  const view = forced ?? autoView(), geo = useMemo(() => fitGeo(piece.notes.filter(n => config.hands === 'both' || n.h === config.hands), st.keys, wd), [piece, st.keys, wd, config.hands]);
  const sv = useRef<ScoreHandle>(null), fv = useRef<FallHandle>(null), kv = useRef<KeyboardHandle>(null), eng = useRef<Engine | null>(null), timer = useRef(0), sess = useRef(0), mem = useRef(0);
  const flash = useRef<{ midi: number; ok: boolean; until: number }[]>([]), listen = useRef<{ t0: number; next: number; notes: Note[] } | null>(null), pausedAt = useRef(0), cb = useRef({ onPass, onSuggest }); cb.current = { onPass, onSuggest };
  const listening = config.mode === 'escuchar', timed = isTimed(config.mode), micOn = io.mic === 'on' && !io.midi.length, hint = view !== 'D' && config.mode !== 'concierto' && config.mode !== 'vista' && config.mode !== 'memoria';
  const silent = micOn && !st.headphones; useEffect(() => { setVolume(st.volume); inputs.headphones = st.headphones; }, [st.volume, st.headphones]);

  const begin = () => {
    clearTimeout(timer.current); setEnded(false); setPaused(false); setOffer(false); setSugg(null); setFing(false); stopAll(); flash.current = []; const t = now() + 0.15; setRate(config.rate);
    if (listening) { eng.current = null; const ns = piece.notes.filter(n => config.hands === 'both' || n.h === config.hands); listen.current = { t0: t + 0.2, next: 0, notes: ns }; setMsg('Escucha y sigue la partitura con la vista.'); sess.current = t; return; }
    listen.current = null; const emit = (o: Out) => {
      const e = eng.current!; const nm = (m: number) => noteName(m, st.naming, piece.measures[0].key);
      if (o.type === 'step') { for (const n of e.steps[o.idx].notes) flash.current.push({ midi: n.m, ok: true, until: now() + 0.22 }); setOffer(false); if (!timed && o.idx % 4 === 0) setMsg(''); }
      else if (o.type === 'wrong') { for (const m of o.midi) flash.current.push({ midi: m, ok: false, until: now() + 0.9 }); if (!timed) { const x = e.expected(); setMsg(o.midi.length ? `Ha sonado ${o.midi.map(nm).join(' y ')}. Toca ${x.map(nm).join(', ')}.` : `Toca ${x.map(nm).join(', ')}.`); } }
      else if (o.type === 'back') setMsg(o.why === 'fragmento' ? 'Volvemos al principio del fragmento, más despacio.' : 'Un compás atrás. Fíjate en los dedos.');
      else if (o.type === 'finger') setFing(true); else if (o.type === 'rate') { setRate(o.rate); } else if (o.type === 'unsure') setMsg('No lo he oído con claridad. No cuenta como fallo.'); else if (o.type === 'offer') setOffer(true);
      else if (o.type === 'partial') setMsg(`Falta ${o.missing.map(nm).join(' y ')}.`); else if (o.type === 'suggest') setSugg({ what: o.what, bar: o.bar });
      else if (o.type === 'pass') endPass(o.result);
    };
    const e = new Engine({ score: piece, hands: config.hands, mode: config.mode, rate: config.rate, rules: st.rules, tolerance: st.tolerance, mic: micOn, countIn: timed ? st.countIn : 0, emit }); eng.current = e; e.start(t); sess.current = t; (window as any).__motor = e;
    setMsg(timed ? 'Entra después de la cuenta.' : config.mode === 'memoria' && mem.current ? 'Hay compases ocultos. Si fallas, vuelven a verse.' : canHear() ? 'Toca cuando quieras. Te sigo.' : 'Toca en el teclado de la pantalla o activa el micrófono.');
  };
  const endPass = (r: PassResult) => {
    const e = eng.current!; store.set(s => { const sk = structuredClone(s.skills); learnFrom(sk, piece, e.steps, r); s.skills = sk; s.recent = [...s.recent.slice(-40), { at: Date.now(), bias: s.calib || inputs.midi.length ? r.bias : 0, timing: r.timing, accuracy: r.accuracy, hands: config.hands }]; });
    if (config.mode === 'memoria') mem.current = r.clean ? Math.min(4, mem.current + 1) : Math.max(0, mem.current - 1);
    const m = cb.current.onPass?.(r, r.seconds); const bias = (store.get().calib || inputs.midi.length) && Math.abs(r.bias) > 0.07 && r.timing < 0.8 ? (r.bias < 0 ? ' Tiendes a adelantarte.' : ' Tiendes a llegar tarde.') : ''; setMsg(m || `${pct(r.accuracy)} de notas y ${pct(r.timing)} a tiempo.${bias}`); setEnded(true);
  };
  // nueva tarea -> arranca sola tras una pausa breve
  const first = useRef(true); useEffect(() => { if (!started || card) return; if (first.current) { first.current = false; begin(); return; } clearTimeout(timer.current); if (auto) timer.current = window.setTimeout(begin, pauseMs); return () => clearTimeout(timer.current); }, [config.key, started, !!card]);
  useEffect(() => () => { clearTimeout(timer.current); stopAll(); }, []);
  useEffect(() => onInput(e => { const g = eng.current; if (!g || paused) return; if (e.kind === 'evidence') { if (!inputs.midi.length) g.evidence(e.ev, e.time); } else if (e.kind === 'on') { g.note(e.midi, e.time); if (e.source === 'midi') flash.current.push({ midi: e.midi, ok: g.expected().includes(e.midi), until: now() + 0.15 }); } }), [paused]);
  // bucle de dibujo
  useEffect(() => {
    let raf = 0, lastBeat = -99, lastCount = 0; const none = new Map<number, NoteState>(), empty = new Set<number>(), acc = { next: 0, eng: null as Engine | null };
    const loop = () => {
      raf = requestAnimationFrame(loop); if (paused) return; const t = now(), e = eng.current, l = listen.current; let tick = 0, status = none, current = empty; const marks: KeyMark[] = []; let c = 0;
      if (l) {
        const p = (t - l.t0) * config.rate; tick = p < 0 ? 0 : secToTick(piece, p); while (l.next < l.notes.length) { const n = l.notes[l.next], at = l.t0 + tickToSec(piece, n.t) / config.rate; if (at > t + 0.25) break; playNote(n.m, at, (tickToSec(piece, n.t + n.d) - tickToSec(piece, n.t)) / config.rate, n.v ?? 0.62); l.next++; }
        current = new Set(l.notes.filter(n => n.t <= tick + 2 && n.t + n.d > tick).map(n => n.id)); for (const n of l.notes) if (current.has(n.id)) marks.push({ midi: n.m, color: n.h === 'R' ? 'md' : 'mi', label: n.f && st.fingers === 'siempre' ? String(n.f) : undefined });
        if (tick >= endOf(piece) - 1 && p > 0) { listen.current = null; setEnded(true); const m = cb.current.onPass?.(null, t - sess.current); setMsg(m || ''); }
      } else if (e) {
        e.tick(t); tick = e.position(t); status = e.status; const s = e.steps[e.idx]; if (timed) { const near = e.steps.slice(e.idx, e.idx + 4).find(x => x.t >= tick - 60); if (near) current = new Set(near.notes.map(n => n.id)); } else if (s && e.running) current = new Set(s.notes.map(n => n.id));
        const showF = st.fingers === 'siempre' || (st.fingers === 'fallo' && e.showFinger); if ((hint || e.showFinger) && e.running) for (const n of (timed ? e.steps.slice(e.idx, e.idx + 4).find(x => x.t >= tick - 60) : s)?.notes ?? []) if (!e.got.has(n.m)) marks.push({ midi: n.m, color: n.h === 'R' ? 'md' : 'mi', soft: !timed && !e.waiting && !!e.idx, label: showF && n.f ? String(n.f) : st.names && view === 'A' ? noteName(n.m, st.naming, piece.measures[0].key) : undefined });
        for (const m of e.got) marks.push({ midi: m, color: 'ok' });
        if (timed && e.running && config.hands !== 'both' && !silent) { if (acc.eng !== e) { acc.eng = e; acc.next = 0; } const oth = piece.notes.filter(n => n.h !== config.hands); while (acc.next < oth.length && e.timeOf(oth[acc.next].t) < t + 0.2) { const n = oth[acc.next++]; if (e.timeOf(n.t) > t - 0.05) playNote(n.m, e.timeOf(n.t), (e.timeOf(n.t + n.d) - e.timeOf(n.t)), 0.45, 0.7); } }
        if (timed && e.running) { const bl = beatLen(piece.measures[0]), b = Math.floor(tick / bl + 0.001); if (tick < 0) c = Math.max(1, Math.ceil(-tick / bl)); if (b !== lastBeat) { lastBeat = b; const ms = piece.measures[Math.max(0, tick < 0 ? 0 : barAt(piece, tick))], inBar = tick < 0 ? ((b % 4) + 4) % 4 : Math.floor((tick - ms.t + 1) / beatLen(ms)); setBeat(inBar); if (st.metronome === 'sonido' && !silent) click(t + 0.01, inBar === 0, 0.35); } }
        else if (lastBeat !== -99) { lastBeat = -99; setBeat(-1); }
      }
      if (c !== lastCount) { lastCount = c; setCount(c); }
      flash.current = flash.current.filter(f => f.until > t); for (const f of flash.current) { const i = marks.findIndex(m => m.midi === f.midi); if (i >= 0) marks.splice(i, 1); marks.push({ midi: f.midi, color: f.ok ? 'ok' : 'bad', label: f.ok ? undefined : '✕' }); }
      let hid: Set<number> | undefined; if (config.mode === 'memoria' && e) { const lv = mem.current, fb = new Set(e.results.map((r, i) => (r.fails ? e.steps[i].bar : -1))); hid = new Set(piece.notes.filter(n => { const b = barAt(piece, n.t); return !fb.has(b) && ((b * 7 + 3) % 4) < lv; }).map(n => n.id)); }
      kv.current?.draw(marks); fv.current?.draw(tick, status, current, hid); if (sv.current) { sv.current.paint(status, hint || listening ? current : empty); sv.current.hide(hid ?? empty); sv.current.cursor(tick); }
    }; raf = requestAnimationFrame(loop); return () => cancelAnimationFrame(raf);
  }, [piece, config.key, paused, hint, st, silent, view, wd]);

  const pause = () => { if (ended) { begin(); return; } if (!paused) { stopAll(); pausedAt.current = now(); setPaused(true); clearTimeout(timer.current); return; } setPaused(false); if (listen.current) { const l = listen.current, d = now() - pausedAt.current; l.t0 += d; const p = (now() - l.t0) * config.rate; l.next = l.notes.findIndex(n => tickToSec(piece, n.t) >= p); if (l.next < 0) l.next = l.notes.length; } else if (timed) begin(); else { const e = eng.current; if (e) e.jump(e.steps[e.idx]?.t ?? 0); } };
  const start = async (mic: boolean) => { await unlock(); if (mic) await Promise.race([startMic(), new Promise(r => setTimeout(r, 20000))]); if (inputs.midiSupported) startMidi(); setStarted(true); };
  const changeRate = (d: number) => { const r = Math.min(1.5, Math.max(0.25, Math.round((rate + d) * 20) / 20)); setRate(r); eng.current?.setRate(r, now()); onConfig?.({ rate: r }); if (listen.current) { const l = listen.current, p = (now() - l.t0) * config.rate; l.t0 = now() - p / r; } };
  const beats = Math.round(piece.measures[0].len / beatLen(piece.measures[0])) || 4, names = st.names && (view === 'A' || view === 'B') ? st.naming : null, showScore = view !== 'A', showFall = view === 'A' || (view === 'B' && !low), H = Math.round(Math.min(innerHeight * (view === 'A' ? 0.3 : 0.24), wd / geo.whites * 5.4));
  return <div className="prac">
    <div className="cab"><button className="b ic plano" aria-label="Salir de la práctica" onClick={onExit}><Icon n="cerrar" /></button><div className="tt"><b>{title}</b><span className="peq gris">{sub}</span></div>
      {!listening && <span className="pulso ocultar-s" aria-hidden="true">{Array.from({ length: Math.min(8, beats) }, (_, i) => <i key={i} className={beat === i ? 'si' : ''} />)}</span>}
      <span className="fila ocultar-s" style={{ gap: 4, flexWrap: 'nowrap' }}><button className="b ic plano" aria-label="Más lento" onClick={() => changeRate(-0.05)}><Icon n="menos" /></button><span className="num" style={{ minWidth: 52, textAlign: 'center' }}>{pct(rate)}</span><button className="b ic plano" aria-label="Más rápido" onClick={() => changeRate(0.05)}><Icon n="mas" /></button></span>
      {menu}<button className="b ic" aria-label="Opciones de práctica" onClick={() => setOpts(true)}><Icon n="opciones" /></button></div>
    <div className={'escena ' + (view === 'B' && low ? 'C' : view)}>
      {showScore && <div className="hoja" data-scroll><ScoreView ref={sv} score={piece} hands={config.hands} scale={st.scoreSize * (wd < 700 ? 0.95 : 1.25)} names={names} fingers={st.fingers === 'siempre' || fing} numbers={config.bars[0] + 1} /></div>}
      {showFall && <div className="caida"><Fall ref={fv} score={piece} geo={geo} hands={config.hands} names={names} fingers={st.fingers === 'siempre' || fing} /></div>}
      {count > 0 && <div className="cuenta" aria-live="polite">{count}</div>}
      {!started && !card && <div className="carta"><div><h2>{title}</h2>{intro ?? <p className="gris">{sub}</p>}<MicError />
        <div className="fila">{io.mic === 'on' || io.midi.length ? <button className="b pri gr" onClick={() => start(io.mic === 'on')}><Icon n="play" />Empezar</button> : <><button className="b pri gr" disabled={io.mic === 'asking'} onClick={() => start(true)}><Icon n="micro" />{io.mic === 'asking' ? 'Esperando permiso…' : 'Empezar y escucharme'}</button><button className="b" onClick={() => start(false)}>Sin micrófono</button></>}</div>
        {io.mic !== 'on' && !io.midi.length && <p className="peq gris">Pon el dispositivo en el atril y usa el altavoz del teclado. Si llevas auriculares en el teclado, la app no puede oírte.</p>}</div></div>}
      {card && <div className="carta"><div>{card}</div></div>}
      {sugg && !card && <div className="carta"><div><h3>{sugg.what === 'separar' ? 'Este punto se resiste a dos manos' : 'Vamos a por un trozo más pequeño'}</h3><p>{sugg.what === 'separar' ? 'Sepáralas un momento: primero la derecha, luego la izquierda, y volvemos a juntarlas.' : `Trabaja solo el compás ${config.bars[0] + sugg.bar + 1} hasta que salga cómodo.`}</p><div className="fila"><button className="b pri" onClick={() => { const s = sugg; setSugg(null); cb.current.onSuggest?.(s.what, config.bars[0] + s.bar); }}>{sugg.what === 'separar' ? 'Separar manos' : 'Practicar ese compás'}</button><button className="b" onClick={() => setSugg(null)}>Seguir igual</button></div></div></div>}
    </div>
    <Keyboard ref={kv} geo={geo} names={st.names ? st.naming : 'c'} height={H} />
    <div className="estado"><button className="b ic pri" aria-label={paused ? 'Seguir' : ended ? 'Repetir' : 'Pausar'} disabled={!started} onClick={pause}><Icon n={paused ? 'play' : ended ? 'repetir' : 'pausa'} /></button><div className="msg" aria-live="polite">{paused ? 'En pausa' : msg}</div>
      {!timed && !listening && started && io.mic === 'on' && <button className={'b' + (offer ? ' pri' : '')} onClick={() => { eng.current?.accept(now()); setOffer(false); setMsg('De acuerdo, seguimos.'); }}>La he tocado bien</button>}{extra}<MicChip compact /></div>
    <Dialog title="Opciones de práctica" open={opts} close={() => setOpts(false)}><PracticeOptions config={config} onConfig={onConfig} rate={rate} changeRate={changeRate} /></Dialog>
  </div>;
}
function PracticeOptions({ config, onConfig, rate, changeRate }: { config: RunConfig; onConfig?: (c: Partial<RunConfig>) => void; rate: number; changeRate: (d: number) => void }) {
  const s = useStore(x => x.settings);
  return <>
    <div><p style={{ marginBottom: 8 }}>Vista</p><Seg label="Vista" v={s.view} set={v => store.setting('view', v)} o={[['auto', 'Según mi nivel'], ['A', 'Notas que caen'], ['B', 'Las dos'], ['C', 'Partitura con pistas'], ['D', 'Solo partitura']]} /></div>
    <div className="fila entre"><span>Tempo</span><span className="fila"><button className="b ic" aria-label="Más lento" onClick={() => changeRate(-0.05)}><Icon n="menos" /></button><span className="num">{pct(rate)}</span><button className="b ic" aria-label="Más rápido" onClick={() => changeRate(0.05)}><Icon n="mas" /></button></span></div>
    {onConfig && <div className="fila entre"><span>Manos</span><Seg label="Manos" v={config.hands} set={h => onConfig({ hands: h })} o={[['R', 'Derecha'], ['L', 'Izquierda'], ['both', 'Las dos']]} /></div>}
    <div className="fila entre"><span>Digitación</span><Seg label="Digitación" v={s.fingers} set={v => store.setting('fingers', v)} o={[['siempre', 'Siempre'], ['fallo', 'Si fallo'], ['nunca', 'Nunca']]} /></div>
    <label className="fila entre">Nombres de las notas<input type="checkbox" checked={s.names} onChange={e => store.setting('names', e.target.checked)} /></label>
    <div className="fila entre"><span>Metrónomo</span><Seg label="Metrónomo" v={s.metronome} set={v => store.setting('metronome', v)} o={[['visual', 'Visual'], ['sonido', 'Con sonido'], ['no', 'No']]} /></div>
    {s.metronome === 'sonido' && <label className="fila entre">Llevo auriculares conectados a este dispositivo<input type="checkbox" checked={s.headphones} onChange={e => store.setting('headphones', e.target.checked)} /></label>}
    {s.metronome === 'sonido' && !s.headphones && <p className="peq gris">Con el micrófono activo el metrónomo solo suena por auriculares, para no confundirse con tu piano.</p>}
    <div className="fila entre"><span>Exigencia al evaluar</span><Seg label="Exigencia" v={s.tolerance} set={v => store.setting('tolerance', v)} o={[['indulgente', 'Indulgente'], ['normal', 'Normal'], ['estricta', 'Estricta']]} /></div>
    <label>Tamaño de la partitura<input type="range" min={0.7} max={1.6} step={0.05} value={s.scoreSize} onChange={e => store.setting('scoreSize', +e.target.value)} /></label>
  </>;
}
