import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Play, Pause, Square, Repeat, Mic, Trash2, Loader2, Headphones, RotateCcw, TriangleAlert, Lock } from 'lucide-react';
import { Language } from '../../types';
import { isRtl, t } from '../../i18n';
import { MultitrackEngine, startTakeRecorder, TakeRecorder } from '../../services/multitrack';
import { getMicStream, stopStream } from '../../services/mediaCapture';
import { formatDuration } from '../../services/recorder';
import { touchLearner } from '../../services/learnerSession';
import { getRecState, onRecState, pauseRecording, recordingStarted, resumeRecording } from '../../services/recordingControl';
import { PracticeTrack, MAX_PRACTICE_TRACKS } from '../../services/practiceApi';
import type { TrackCommand } from '../../services/liveTracks';
import { ConfirmDialog } from './ConfirmDialog';
import { useTheme } from '../../services/theme';
import { analyzeVoice, VoiceAnalysis } from '../../services/pitch';
import { LiveVoice } from '../../services/liveVoice';
import { drawLive, drawPitch, prepareCanvas, waveColors } from '../../services/drawWave';
import { CompareTake, PitchCompare } from './PitchCompare';

const ROW_H = 72;
const ACTION_ROW_H = 108; // with the delete / record again buttons, or the hint why there are none
const WAVE_H = 56;
// The engine starts its sound this long after play().
const ENGINE_LEAD_MS = 30;
// Rough constant for mic input + speaker output latency: the take is placed this much earlier.
const IO_LATENCY_SEC = 0.05;

export interface ReferenceInfo { id: string; title: string; kind: 'AUDIO' | 'VIDEO' }
export interface RecordedTake { blob: Blob; name: string; offsetSec: number; durationSec: number }

interface MultitrackViewProps {
  language: Language;
  reference?: ReferenceInfo | null;
  tracks: PracticeTrack[];
  readOnly?: boolean;
  isNew?: (track: PracticeTrack) => boolean; // these tracks get the "New take" label
  resolveReferenceUrl: (mediaId: string) => Promise<string>;
  resolveTrackUrl: (trackId: string) => Promise<string>;
  uploadTake?: (take: RecordedTake) => Promise<PracticeTrack>;
  onTrackAdded?: (track: PracticeTrack) => void;
  onRename?: (id: string, name: string) => void;
  onVolume?: (id: string, volume: number) => void;
  onMute?: (id: string, muted: boolean) => void;
  onDelete?: (id: string) => Promise<void> | void;
  /** What the question before deleting says. */
  deleteText?: string;
  /** Off to begin with where the student listens first and then repeats. */
  hearWhileRecording?: boolean;
  onActivity?: (activity: Activity) => void;
  /** What is played or stopped here, for another player to follow. */
  onTransport?: (command: TrackCommand) => void;
  /** The other end: do what that player does. */
  command?: TrackCommand | null;
}

export type Activity = 'idle' | 'playing' | 'recording';

interface RowState { name: string; volume: number; muted: boolean }
type LoadStatus = 'loading' | 'ready' | 'error';
interface PendingTake { id: string; name: string; offsetSec: number; durationSec: number; blob: Blob; state: 'uploading' | 'error'; error?: string;
  /** The take this one was recorded instead of: it goes once this one is safe. */
  replaces?: string }
interface RecSession { rec: TakeRecorder; stream: MediaStream; meter: { read: () => number; dispose: () => void }; live: LiveVoice; from: number; startedAt: number; tStart: number; tPlay: number; ended: () => void;
  /** The other tracks are heard while recording: they and the take move together. */
  hear: boolean;
  /** Where the timeline stood when the recording was paused. */
  point: number;
  /** Recorded instead of this take, which is silent meanwhile. */
  again?: PracticeTrack }
/** The unfinished take as a track of the engine, so it can be heard while the recording waits. */
const SO_FAR = 'so-far';

/** Marks a track recorded after the review, and the session it is in. */
export const NewTakeChip: React.FC<{ language: Language }> = ({ language }) => (
  <span title={t(language, 'media.newTakeHint')} className="ms-auto shrink-0 text-[11px] font-medium px-1.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">{t(language, 'media.newTake')}</span>
);

// Peaks are drawn once per (data, width) into a canvas - no per-frame work.
const Waveform: React.FC<{ peaks: Float32Array; width: number; color: string; soft?: boolean }> = React.memo(({ peaks, width, color, soft }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const cw = Math.max(1, Math.min(4096, Math.ceil(width)));
    c.width = cw;
    c.height = WAVE_H;
    const g = c.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, cw, WAVE_H);
    let max = 0.05;
    for (let i = 0; i < peaks.length; i++) if (peaks[i] > max) max = peaks[i];
    g.fillStyle = color;
    const mid = WAVE_H / 2;
    const B = peaks.length;
    for (let x = 0; x < cw; x++) {
      const a = Math.floor((x * B) / cw);
      const b = Math.max(a + 1, Math.floor(((x + 1) * B) / cw));
      let p = 0;
      for (let i = a; i < b && i < B; i++) if (peaks[i] > p) p = peaks[i];
      const h = Math.max(1, Math.sqrt(p / max) * (WAVE_H - 4));
      g.fillRect(x, mid - h / 2, 1, h);
    }
  }, [peaks, width, color]);
  return <canvas ref={ref} style={{ width: '100%', height: WAVE_H, display: 'block', opacity: soft ? 0.4 : 1 }} />;
});

/** Pitch line over a track's wave. */
const PitchLine: React.FC<{ voice: VoiceAnalysis; width: number; color: string }> = React.memo(({ voice, width, color }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const w = Math.min(8192, width);
    const g = prepareCanvas(ref.current, w, WAVE_H);
    if (g) drawPitch(g, voice, 0, voice.duration, { x: 0, w, top: 0, h: WAVE_H }, color, voice.median, 2);
  }, [voice, width, color]);
  return <canvas ref={ref} className="absolute inset-0 w-full h-full" />;
});

/** The take being recorded: wave and pitch grow under the professor's track. */
const LiveTrack: React.FC<{ voice: LiveVoice; pps: number; seconds: number; theme: string; pitch: boolean }> = ({ voice, pps, seconds, theme, pitch }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  // Only the newest part is redrawn on long takes; that is where the student is looking.
  const span = Math.min(Math.max(1, seconds + 0.5), 1600 / pps);
  const from = Math.max(0, seconds + 0.5 - span);
  const view = useRef({ from, span });
  view.current = { from, span };
  useEffect(() => {
    let frame = 0, drawn = '';
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const { from: t0, span: len } = view.current;
      const now = `${voice.points.length}/${t0}/${len}`;
      if (!ref.current || now === drawn) return;
      drawn = now;
      const w = Math.round(len * pps);
      const g = prepareCanvas(ref.current, w, WAVE_H);
      if (g) drawLive(g, voice.points, pitch ? voice.median : 0, t0, t0 + len, { x: 0, w, top: 0, h: WAVE_H }, waveColors('student', theme));
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [voice, pps, theme, pitch]);
  return <canvas ref={ref} className="absolute top-0" style={{ left: from * pps, width: Math.round(span * pps), height: WAVE_H }} />;
};

function niceStep(pps: number): number {
  const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  for (const s of steps) if (s * pps >= 64) return s;
  return 900;
}

export const MultitrackView: React.FC<MultitrackViewProps> = ({
  language, reference, tracks, readOnly, isNew, resolveReferenceUrl, resolveTrackUrl, uploadTake, onTrackAdded, onRename, onVolume, onMute, onDelete, deleteText,
  hearWhileRecording = true, onActivity, onTransport, command,
}) => {
  const [theme] = useTheme();
  const headW = readOnly ? 180 : 216; // the student's buttons need the room
  // Time runs from left to right in every language, as in the other players. Only the texts follow the language.
  const textDir = isRtl(language) ? 'rtl' : 'ltr';
  const engineRef = useRef<MultitrackEngine | null>(null);
  const eng = () => (engineRef.current ??= new MultitrackEngine());
  const known = useRef<Set<string>>(new Set());
  const refEngineId = useRef<string | null>(null);

  const [rs, setRs] = useState<Record<string, RowState>>({});
  const [status, setStatus] = useState<Record<string, LoadStatus>>({});
  const [solo, setSolo] = useState<Record<string, boolean>>({});
  const [pending, setPending] = useState<PendingTake[]>([]);
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(false);
  const [recording, setRecording] = useState(false);
  const [redoing, setRedoing] = useState<string | null>(null); // the take being recorded again
  const [finishing, setFinishing] = useState(false); // stopped, but not yet a row
  const [recPaused, setRecPaused] = useState(false);
  // Another recorder is running (the professor records the call): nothing may sound into it.
  const [otherRec, setOtherRec] = useState(getRecState() !== 'off');
  useEffect(() => onRecState((s) => {
    setRecPaused(s === 'paused');
    const other = s !== 'off' && !recRef.current;
    setOtherRec(other);
    if (other) halt();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);
  const [only, setOnly] = useState<string | null>(null); // the track played on its own
  const marks = useRef<Record<string, number>>({});      // where each track was paused
  const chosen = useRef(false);                          // the student put the red line there
  const [hear, setHear] = useState(hearWhileRecording);
  const [soFar, setSoFar] = useState(false);
  const [recElapsed, setRecElapsed] = useState(0);
  const [recFrom, setRecFrom] = useState(0);
  const [pps, setPps] = useState(40);
  const [error, setError] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [boxW, setBoxW] = useState(800);

  const scrollerRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const meterRef = useRef<HTMLDivElement>(null);
  const ppsRef = useRef(pps);
  const userZoomed = useRef(false);
  const recRef = useRef<RecSession | null>(null);
  const takeCounter = useRef(0);
  const tracksRef = useRef(tracks); // an upload ends long after the render that started it
  tracksRef.current = tracks;

  ppsRef.current = pps;
  const markStatus = (id: string, s: LoadStatus) => setStatus((p) => ({ ...p, [id]: s }));

  // ---- engine lifecycle ----
  useEffect(() => {
    const e = eng();
    e.onEnded = () => { setPlaying(false); setOnly(null); paint(); };
    return () => {
      const r = recRef.current;
      if (r) { r.ended(); r.rec.cancel(); stopStream(r.stream); r.meter.dispose(); r.live.stop(); recRef.current = null; }
      e.onEnded = null;
      e.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    setBoxW(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ---- reference sync ----
  useEffect(() => {
    const e = eng();
    const newId = reference ? `ref:${reference.id}` : null;
    if (refEngineId.current && refEngineId.current !== newId) { e.removeTrack(refEngineId.current); }
    refEngineId.current = newId;
    if (!reference || !newId) return;
    if (!e.hasTrack(newId)) {
      e.addTrack(newId, { offset: 0 });
      setRs((p) => (p[newId] ? p : { ...p, [newId]: { name: reference.title, volume: 1, muted: false } }));
      markStatus(newId, 'loading');
      resolveReferenceUrl(reference.id)
        .then((u) => e.loadTrack(newId, u))
        .then(() => markStatus(newId, 'ready'), () => markStatus(newId, 'error'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reference?.id]);

  // ---- student tracks sync ----
  useEffect(() => {
    const e = eng();
    const ids = new Set(tracks.map((x) => x.id));
    for (const tr of tracks) {
      if (e.hasTrack(tr.id)) { known.current.add(tr.id); continue; }
      known.current.add(tr.id);
      e.addTrack(tr.id, { offset: tr.offsetSec, volume: tr.volume, muted: tr.muted });
      setRs((p) => (p[tr.id] ? p : { ...p, [tr.id]: { name: tr.name, volume: tr.volume, muted: tr.muted } }));
      markStatus(tr.id, 'loading');
      resolveTrackUrl(tr.id)
        .then((u) => e.loadTrack(tr.id, u, tr.durationSec))
        .then(() => markStatus(tr.id, 'ready'), () => markStatus(tr.id, 'error'));
    }
    const pendIds = new Set(pending.map((p) => p.id));
    known.current.forEach((id) => {
      if (!ids.has(id) && !pendIds.has(id)) dropTrack(id);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tracks]);

  // ---- pitch of every loaded track, one after another ----
  const analysed = useRef(new WeakMap<AudioBuffer, VoiceAnalysis>());
  const [voices, setVoices] = useState<Record<string, VoiceAnalysis>>({});
  const [showPitch, setShowPitch] = useState(true);
  const readyIds = Object.keys(status).filter((id) => status[id] === 'ready').join('|');
  useEffect(() => {
    let cancelled = false;
    (async () => {
      for (const id of readyIds ? readyIds.split('|') : []) {
        const buffer = engineRef.current?.getTrack(id)?.buffer;
        if (!buffer || analysed.current.has(buffer)) continue;
        const voice = await analyzeVoice(buffer, () => cancelled);
        if (cancelled || !voice) return;
        analysed.current.set(buffer, voice);
        setVoices((v) => ({ ...v, [id]: voice }));
      }
    })();
    return () => { cancelled = true; };
  }, [readyIds]);
  // By buffer, not by id: a take gets a new id once it is uploaded.
  const voiceOf = (id: string): VoiceAnalysis | undefined => {
    const buffer = engineRef.current?.getTrack(id)?.buffer;
    return buffer ? analysed.current.get(buffer) || voices[id] : undefined;
  };

  // ---- fit-to-width until the user zooms ----
  const engDur = eng().getDuration();
  const recEnd = recording ? recFrom + recElapsed + 2 : 0;
  const viewDur = Math.max(engDur, recEnd, 10);
  useEffect(() => {
    if (userZoomed.current || recording) return;
    const fit = (boxW - headW - 24) / Math.max(10, Math.ceil(engDur));
    setPps(Math.max(4, Math.min(300, fit)));
  }, [boxW, Math.ceil(engDur), recording]); // eslint-disable-line react-hooks/exhaustive-deps
  const totalW = Math.ceil(viewDur * pps) + 24;

  // ---- playhead painting (refs only, no React renders) ----
  const paint = useCallback(() => {
    const e = engineRef.current;
    if (!e) return;
    const cur = e.getCurrentTime();
    if (playheadRef.current) playheadRef.current.style.transform = `translateX(${cur * ppsRef.current}px)`;
    if (timeRef.current) timeRef.current.textContent = `${formatDuration(cur)} / ${formatDuration(Math.max(e.getDuration(), 0))}`;
    const r = recRef.current;
    if (r && meterRef.current) meterRef.current.style.width = `${Math.round(r.meter.read() * 100)}%`;
    return cur;
  }, []);

  useEffect(() => {
    if (!playing && !recording) { paint(); return; }
    let id = 0;
    const loopFn = () => {
      const cur = paint();
      const sc = scrollerRef.current;
      const r = recRef.current;
      // Recording without the other tracks: they wait, and the end of the take is what moves.
      const at = r && !r.hear && getRecState() === 'on' ? r.from + recordedSec(r) : engineRef.current?.isPlaying() ? cur : null;
      if (sc && at != null) {
        const x = headW + at * ppsRef.current;
        if (x > sc.scrollLeft + sc.clientWidth - 30 || x < sc.scrollLeft + headW) sc.scrollLeft = Math.max(0, x - headW - 40);
      }
      id = requestAnimationFrame(loopFn);
    };
    id = requestAnimationFrame(loopFn);
    return () => cancelAnimationFrame(id);
  }, [playing, recording, paint, pps, engDur, headW]); // engDur: repaint "0:00 / total" once tracks finish loading

  // keep the learner PIN session alive while practising
  useEffect(() => {
    if (readOnly || (!playing && !recording)) return;
    touchLearner();
    const id = window.setInterval(touchLearner, 30000);
    return () => clearInterval(id);
  }, [readOnly, playing, recording]);

  // ---- transport ----
  /** Pause whatever is heard. */
  const halt = () => {
    const e = engineRef.current;
    if (!e?.isPlaying()) return;
    const id = e.getOnly();
    e.pause();
    if (id) marks.current[id] = e.getCurrentTime();
    setPlaying(false);
    setOnly(null);
  };
  /** Out of the engine, also when it is the one playing on its own. */
  const dropTrack = (id: string) => {
    if (engineRef.current?.getOnly() === id) halt();
    engineRef.current?.removeTrack(id);
    known.current.delete(id);
    delete marks.current[id];
  };
  const live = recording && !recPaused;
  const blocked = live || otherRec;
  const togglePlay = () => {
    const e = eng();
    if (!readOnly) touchLearner();
    if (e.isPlaying()) { chosen.current = !e.getOnly(); halt(); } else { e.setLoop(loop); e.play(); setPlaying(true); }
    tell();
    paint();
  };
  /** Each track goes on where it was paused, so the professor can be heard bit by bit between takes.
   *  Otherwise from the red line if it was just put there, or from the track's own start. */
  const toggleTrack = (id: string) => {
    const e = eng();
    if (!readOnly) touchLearner();
    const running = e.getOnly() === id;
    halt();
    if (!running) {
      const from = marks.current[id] ?? (chosen.current ? e.getCurrentTime() : 0);
      delete marks.current[id];
      chosen.current = false;
      e.setLoop(loop);
      e.play(from, false, id);
      setOnly(id);
      setPlaying(true);
    }
    tell();
    paint();
  };
  const tell = () => {
    const e = eng();
    onTransport?.({ action: e.isPlaying() ? 'play' : 'pause', at: Math.max(0, e.getCurrentTime()), only: e.getOnly(), loop });
  };
  // The professor plays the same tracks: follow. Never into a recording.
  useEffect(() => {
    const e = engineRef.current;
    if (!command || !e || getRecState() === 'on' || (getRecState() === 'paused' && !recRef.current)) return;
    halt();
    if (command.action === 'play' && (!command.only || e.hasTrack(command.only))) {
      e.setLoop(command.loop);
      e.play(command.at, false, command.only);
      setOnly(command.only);
      setPlaying(true);
    }
    paint();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command]);
  const stopAll = () => {
    marks.current = {};
    chosen.current = false;
    eng().stop(); setPlaying(false); setOnly(null); tell(); paint();
    if (scrollerRef.current) scrollerRef.current.scrollLeft = 0; // the red line is back at the start: show it
  };
  const toggleLoop = () => {
    const v = !loop;
    setLoop(v);
    const e = eng();
    e.setLoop(v);
    if (e.isPlaying()) onTransport?.({ action: 'play', at: e.getCurrentTime(), only: e.getOnly(), loop: v });
  };

  const seekFromEvent = (ev: React.PointerEvent<HTMLDivElement>) => {
    if (blocked) return;
    marks.current = {};
    chosen.current = true;
    const rect = ev.currentTarget.getBoundingClientRect();
    const sec = Math.max(0, Math.min(viewDur, (ev.clientX - rect.left) / ppsRef.current));
    eng().seek(sec);
    if (eng().isPlaying()) tell();
    paint();
  };
  const onRulerDown = (ev: React.PointerEvent<HTMLDivElement>) => {
    if (blocked) return;
    ev.currentTarget.setPointerCapture(ev.pointerId);
    seekFromEvent(ev);
  };
  const onRulerMove = (ev: React.PointerEvent<HTMLDivElement>) => {
    if (ev.buttons & 1) seekFromEvent(ev);
  };

  // ---- per-track controls ----
  const getRow = (id: string, fallback: RowState): RowState => rs[id] || fallback;
  const patchRow = (id: string, p: Partial<RowState>, fallback: RowState) => setRs((prev) => ({ ...prev, [id]: { ...(prev[id] || fallback), ...p } }));

  const changeVolume = (id: string, v: number, fb: RowState, persistId?: string) => {
    eng().setVolume(id, v);
    patchRow(id, { volume: v }, fb);
    if (persistId) onVolume?.(persistId, v);
  };
  const toggleMute = (id: string, cur: RowState, persistId?: string) => {
    const m = !cur.muted;
    eng().setMuted(id, m);
    patchRow(id, { muted: m }, cur);
    if (persistId) onMute?.(persistId, m);
  };
  const toggleSolo = (id: string) => {
    const v = !solo[id];
    eng().setSolo(id, v);
    setSolo((p) => ({ ...p, [id]: v }));
  };

  const confirmDelete = async () => {
    const id = confirmDel;
    setConfirmDel(null);
    if (!id) return;
    const pend = pending.find((p) => p.id === id);
    try {
      if (!pend) await onDelete?.(id);
      dropTrack(id);
      setPending((p) => p.filter((x) => x.id !== id));
    } catch (e: any) {
      setError(e.message);
    }
  };

  // ---- recording ----
  const takeCount = tracks.filter((x) => !x.fromProfessor).length + pending.length;
  const atLimit = tracks.length + pending.length >= MAX_PRACTICE_TRACKS;

  const recordedSec = (r: RecSession) => Math.max(0, (performance.now() - r.startedAt - r.rec.pausedMs()) / 1000);
  // Heard along: the recorder started `gap` seconds before the playhead began moving, and mic/speaker
  // latency delays what the student hears; the take lies earlier by both (never below 0).
  const takeOffset = (r: RecSession) => (r.hear ? Math.max(0, r.from - Math.max(0, (r.tPlay - r.tStart) / 1000) - IO_LATENCY_SEC) : r.from);

  /** The recording waits: what is recorded so far can be heard like any other track. */
  const loadSoFar = async (r: RecSession) => {
    try {
      const e = eng();
      const buffer = await e.decode(await (await r.rec.soFar()).arrayBuffer());
      if (recRef.current !== r || getRecState() !== 'paused') return;
      e.removeTrack(SO_FAR);
      e.addTrack(SO_FAR, { offset: takeOffset(r) });
      e.setBuffer(SO_FAR, buffer);
      setSoFar(true);
    } catch (err) {
      console.warn('The unfinished take cannot be played yet:', err); // recording goes on all the same
    }
  };
  const dropSoFar = () => { engineRef.current?.removeTrack(SO_FAR); delete marks.current[SO_FAR]; setSoFar(false); };

  /** The take that was silent while it was recorded again. */
  const unsilence = (tr: PracticeTrack) => {
    engineRef.current?.setMuted(tr.id, getRow(tr.id, tr).muted);
    engineRef.current?.setSolo(tr.id, !!solo[tr.id]);
  };

  /** `again`: record instead of this take. It does not count towards the limit, and stays until the new one exists. */
  const startRecord = async (again?: PracticeTrack) => {
    if (readOnly || recRef.current || (atLimit && !again) || getRecState() !== 'off') return;
    setError(null);
    touchLearner();
    let stream: MediaStream;
    try { stream = await getMicStream(); } catch { setError(t(language, 'micUnavailable')); return; }
    if (!engineRef.current || recRef.current || getRecState() !== 'off') { stopStream(stream); return; } // closed, or the professor was faster
    const e = eng();
    halt();
    try {
      // From the red line. At the very end of everything there is nothing to repeat: from the start.
      // Again: where the old take was made (heard along, takeOffset() places it this much earlier).
      const at = e.getCurrentTime();
      const from = again
        ? (hear && again.offsetSec > 0 ? again.offsetSec + IO_LATENCY_SEC + ENGINE_LEAD_MS / 1000 : again.offsetSec)
        : at >= e.getDuration() - 0.05 ? 0 : at;
      const rec = startTakeRecorder(stream);
      const tStart = await rec.started;
      const meter = e.createMeter(stream);
      const tPlay = performance.now() + 30; // engine schedules playback ~30ms ahead
      e.setLoop(false);
      if (again) { e.setMuted(again.id, true); e.setSolo(again.id, false); }
      if (hear) e.play(from, true);
      const voice = new LiveVoice(stream);
      const r: RecSession = { rec, stream, meter, live: voice, from, startedAt: hear ? performance.now() : tStart, tStart, tPlay, ended: () => {}, hear, point: from, again };
      recRef.current = r;
      // While it waits the student may listen to any track, as often as needed. Then the take goes on
      // where it stopped; tracks heard along go back to that place too, so the take stays in time.
      let resumeTimer = 0;
      r.ended = recordingStarted({
        pause: () => {
          clearTimeout(resumeTimer);
          rec.pause();
          voice.setPaused(true);
          if (hear) { r.point = e.getCurrentTime(); e.pause(); setPlaying(false); }
          setRecElapsed(recordedSec(r));
          void loadSoFar(r);
        },
        resume: () => {
          halt();
          dropSoFar();
          if (!hear) { rec.resume(); voice.setPaused(false); return; }
          e.setLoop(false);
          e.play(r.point, true);
          setPlaying(true);
          resumeTimer = window.setTimeout(() => { rec.resume(); voice.setPaused(false); }, ENGINE_LEAD_MS);
        },
      });
      setRecFrom(from);
      setRecElapsed(0);
      setRecording(true);
      setRedoing(again?.id ?? null);
      setPlaying(hear);
    } catch {
      if (again) unsilence(again);
      stopStream(stream);
      setError(t(language, 'micUnavailable'));
    }
  };

  // elapsed counter for the recording row (4 Hz)
  useEffect(() => {
    if (!recording) return;
    const id = window.setInterval(() => {
      const r = recRef.current;
      if (r) setRecElapsed(recordedSec(r));
    }, 250);
    return () => clearInterval(id);
  }, [recording]);

  /** Everything around a recording that is over, kept or not. */
  const closeRecording = (r: RecSession) => {
    const e = eng();
    dropSoFar();
    if (r.again) unsilence(r.again);
    if (r.hear) { e.pause(); e.seek(r.from); } // the next take starts at the same place
    setPlaying(false);
    r.meter.dispose();
    r.live.stop();
    stopStream(r.stream);
    setRecording(false);
    setRedoing(null);
    if (meterRef.current) meterRef.current.style.width = '0%';
  };

  /** Give up recording again: the old take stays as it was. */
  const cancelRecord = () => {
    const r = recRef.current;
    if (!r) return;
    recRef.current = null;
    halt();
    r.ended();
    r.rec.cancel();
    closeRecording(r);
  };

  const stopRecord = async () => {
    const r = recRef.current;
    if (!r) return;
    recRef.current = null;
    halt();
    r.ended();
    const e = eng();
    setFinishing(true);
    const blob = await r.rec.stop();
    closeRecording(r);
    const rawDur = (performance.now() - r.tStart - r.rec.pausedMs()) / 1000;
    const offsetSec = takeOffset(r);
    takeCounter.current += 1;
    const localId = `local-${Date.now()}-${takeCounter.current}`;
    const name = r.again ? getRow(r.again.id, r.again).name : `${t(language, 'psTake')} ${takeCount + 1}`;
    let durationSec = rawDur;
    e.addTrack(localId, { offset: offsetSec });
    try {
      const buf = await e.decode(await blob.arrayBuffer());
      e.setBuffer(localId, buf);
      durationSec = buf.duration;
      markStatus(localId, 'ready');
    } catch {
      markStatus(localId, 'error');
    }
    known.current.add(localId); // only now: a change of the list meanwhile would take it out again
    const p: PendingTake = { id: localId, name, offsetSec, durationSec, blob, state: 'uploading', replaces: r.again?.id };
    setFinishing(false);
    setRs((prev) => ({ ...prev, [localId]: { name, volume: 1, muted: false } }));
    setPending((prev) => [...prev, p]);
    paint();
    void doUpload(p);
  };

  /** The take that was replaced. Gone already is fine. */
  const removeReplaced = async (id: string) => {
    try { await onDelete?.(id); } catch (err) { if ((err as { status?: number }).status !== 404) throw err; }
    dropTrack(id);
  };

  const doUpload = async (p: PendingTake) => {
    if (!uploadTake) return;
    setPending((prev) => prev.map((x) => (x.id === p.id ? { ...x, state: 'uploading', error: undefined } : x)));
    // The new take is saved first and the old one deleted after. Only a full session has to make
    // room first; if the upload then fails, the new sound waits here to be sent again.
    let old = tracksRef.current.find((x) => x.id === p.replaces && !x.locked && !x.fromProfessor)?.id;
    try {
      if (old && tracksRef.current.length >= MAX_PRACTICE_TRACKS) {
        await removeReplaced(old);
        old = undefined;
        setPending((prev) => prev.map((x) => (x.id === p.id ? { ...x, replaces: undefined } : x)));
      }
      const track = await uploadTake({ blob: p.blob, name: p.name, offsetSec: p.offsetSec, durationSec: Math.max(1, Math.round(p.durationSec)) });
      const e = eng();
      e.rekey(p.id, track.id);
      known.current.delete(p.id);
      known.current.add(track.id);
      setStatus((s) => { const { [p.id]: v, ...rest } = s; return { ...rest, [track.id]: v || 'ready' }; });
      setRs((s) => { const { [p.id]: v, ...rest } = s; return { ...rest, [track.id]: v || { name: track.name, volume: track.volume, muted: track.muted } }; });
      setPending((prev) => prev.filter((x) => x.id !== p.id));
      onTrackAdded?.(track);
      if (old) await removeReplaced(old).catch((err) => setError(err.message)); // both takes stay
    } catch (err: any) {
      setPending((prev) => prev.map((x) => (x.id === p.id ? { ...x, state: 'error', error: err.message } : x)));
    }
  };

  // ---- rows ----
  interface Row { id: string; persistId?: string; kind: 'ref' | 'prof' | 'take'; name: string; offsetSec: number; volume: number; muted: boolean; pend?: PendingTake; locked?: boolean; isNew?: boolean }
  const rows: Row[] = [];
  if (reference) {
    const id = `ref:${reference.id}`;
    const r = getRow(id, { name: reference.title, volume: 1, muted: false });
    rows.push({ id, kind: 'ref', name: reference.title, offsetSec: 0, volume: r.volume, muted: r.muted });
  }
  for (const tr of tracks) {
    const r = getRow(tr.id, { name: tr.name, volume: tr.volume, muted: tr.muted });
    // Reviewed takes: volume and mute still work while listening, they are just not saved any more.
    rows.push({ id: tr.id, persistId: tr.locked ? undefined : tr.id, kind: tr.fromProfessor ? 'prof' : 'take', name: readOnly ? tr.name : r.name, offsetSec: tr.offsetSec, volume: r.volume, muted: r.muted, locked: tr.locked, isNew: isNew?.(tr) });
  }
  for (const p of pending) {
    const r = getRow(p.id, { name: p.name, volume: 1, muted: false });
    rows.push({ id: p.id, kind: 'take', name: r.name, offsetSec: p.offsetSec, volume: r.volume, muted: r.muted, pend: p });
  }

  // Compared with the shared file, or with the last recording the professor made.
  const refRow = rows.find((r) => r.kind === 'ref') || rows.filter((r) => r.kind === 'prof' && voiceOf(r.id)).pop();
  const refVoice = refRow && voiceOf(refRow.id);
  const compareTakes: CompareTake[] = rows.flatMap((r) => {
    const voice = r.kind === 'take' ? voiceOf(r.id) : undefined;
    return voice ? [{ id: r.id, name: r.name, offsetSec: r.offsetSec - (refRow?.offsetSec || 0), voice }] : [];
  });

  const ticks: number[] = [];
  const step = niceStep(pps);
  for (let s = 0; s <= viewDur; s += step) ticks.push(s);

  const btn = 'w-6 h-6 rounded text-[11px] font-bold border transition-colors shrink-0';
  const trackPlay = (id: string, ready: boolean) => (
    <button onClick={() => toggleTrack(id)} disabled={blocked || !ready} aria-pressed={only === id}
      title={t(language, only === id ? 'psPause' : 'psPlayTrack')} aria-label={t(language, only === id ? 'psPause' : 'psPlayTrack')}
      className={`${btn} inline-flex items-center justify-center disabled:opacity-40 ${only === id ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-200' : 'border-white/15 text-slate-200 hover:border-white/30'}`}>
      {only === id ? <Pause className="w-3 h-3" aria-hidden /> : <Play className="w-3 h-3" aria-hidden />}
    </button>
  );

  // A take that is not a track yet still counts as recording: the screen must not close on it.
  const activity: Activity = recording || finishing || pending.some((p) => p.state === 'uploading') ? 'recording' : playing ? 'playing' : 'idle';
  const onActivityRef = useRef(onActivity);
  onActivityRef.current = onActivity;
  useEffect(() => { onActivityRef.current?.(activity); }, [activity]);

  return (
    <div className="space-y-3">
      {/* Transport */}
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={togglePlay} disabled={blocked} className="btn-primary w-9 !px-0" title={playing ? t(language, 'psPause') : t(language, 'psPlay')} aria-label={playing ? t(language, 'psPause') : t(language, 'psPlay')}>
          {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
        </button>
        <button onClick={stopAll} disabled={blocked} className="btn-icon" title={t(language, 'psStop')} aria-label={t(language, 'psStop')}><Square className="w-4 h-4" /></button>
        <button onClick={toggleLoop} aria-pressed={loop} title={t(language, 'psLoop')} aria-label={t(language, 'psLoop')}
          className={`btn-icon ${loop ? '!bg-emerald-500/15 !text-emerald-300 !border-emerald-500/40' : ''}`}><Repeat className="w-4 h-4" /></button>
        <span ref={timeRef} className="font-mono text-sm text-slate-100 tabular-nums px-2">00:00 / 00:00</span>

        <div className="flex flex-wrap items-center gap-3 ms-auto">
          <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
            <input type="checkbox" checked={showPitch} onChange={(e) => setShowPitch(e.target.checked)} className="w-3.5 h-3.5 accent-emerald-500" />{t(language, 'wave.showPitch')}
          </label>
          {!readOnly && (reference || tracks.length > 0) && (
            <label title={t(language, 'psHearTip')} className={`flex items-center gap-1.5 text-xs text-slate-300 ${recording ? 'opacity-50' : 'cursor-pointer'}`}>
              <input type="checkbox" checked={hear} disabled={recording} onChange={(e) => setHear(e.target.checked)} className="w-3.5 h-3.5 accent-emerald-500" />{t(language, 'psHear')}
            </label>
          )}
          <label className="flex items-center gap-2 text-xs text-slate-400">
            {t(language, 'psZoom')}
            <input type="range" min={4} max={300} value={Math.round(pps)} onChange={(e) => { userZoomed.current = true; setPps(Number(e.target.value)); }} className="w-24 accent-emerald-500" />
          </label>
          {!readOnly && (recording ? (
            <>
              {redoing && <button onClick={cancelRecord} className="btn-ghost">{t(language, 'cancel')}</button>}
              <button onClick={recPaused ? resumeRecording : pauseRecording} className="btn-outline">
                {recPaused ? <Mic className="w-4 h-4" aria-hidden /> : <Pause className="w-4 h-4" aria-hidden />}<span>{t(language, recPaused ? 'recContinue' : 'recPause')}</span>
              </button>
              <button onClick={() => void stopRecord()} className="btn-danger"><Square className="w-4 h-4" aria-hidden /><span>{t(language, 'finishRecording')}</span></button>
            </>
          ) : (
            <button onClick={() => void startRecord()} disabled={atLimit || otherRec} title={atLimit ? t(language, 'psMaxTracks') : undefined}
              className="btn-danger"><Mic className="w-4 h-4" aria-hidden /><span>{t(language, 'psRecordTrack')}</span></button>
          ))}
        </div>
      </div>

      {!readOnly && (
        <div className={`flex items-center gap-2 text-xs rounded-lg px-3 py-2 border ${recording ? 'text-amber-200 bg-amber-500/10 border-amber-500/30' : 'text-slate-400 border-transparent px-0'}`} role="status">
          <Headphones className="w-4 h-4 shrink-0" aria-hidden />{t(language, recording && recPaused ? 'psWaiting' : hear ? 'psHeadphones' : 'psListenRepeat')}
          {atLimit && <span className="ms-auto text-amber-300">{t(language, 'psMaxTracks')}</span>}
        </div>
      )}
      {error && <div className="text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2" role="alert">{error}</div>}

      {/* Timeline */}
      <div ref={scrollerRef} dir="ltr" className="overflow-x-auto overflow-y-hidden glass-panel bg-black/30">
        <div className="relative" style={{ width: headW + totalW }}>
          {/* Ruler */}
          <div className="flex h-7 border-b border-white/10">
            <div className="sticky left-0 z-20 shrink-0 bg-[var(--bg-surface)] border-r border-white/10" style={{ width: headW }} />
            <div className="relative cursor-pointer select-none touch-none" style={{ width: totalW }} onPointerDown={onRulerDown} onPointerMove={onRulerMove}>
              {ticks.map((s) => (
                <div key={s} className="absolute top-0 bottom-0 border-l border-white/10 pl-1 text-[11px] text-slate-400 font-mono leading-7" style={{ left: s * pps }}>{formatDuration(s)}</div>
              ))}
            </div>
          </div>

          {rows.length === 0 && !recording && (
            <div dir={textDir} className="p-6 text-center text-sm text-slate-500" style={{ marginLeft: 0 }}>{t(language, 'psNoTracks')}</div>
          )}

          {rows.map((row) => {
            const isRef = row.kind !== 'take';
            const st = status[row.id] || 'loading';
            const peaks = st === 'ready' ? eng().getPeaks(row.id) : null;
            const length = eng().getLength(row.id);
            const voice = voiceOf(row.id);
            const w = length ? Math.max(2, length * pps) : 0;
            const accent = isRef ? 'amber' : 'emerald';
            const dim = row.muted ? 'opacity-40' : '';
            const fb: RowState = { name: row.name, volume: row.volume, muted: row.muted };
            const canEdit = !readOnly && !isRef && !row.pend && !row.locked;
            // The professor may delete every track; the student only their own, until it is reviewed.
            const canDelete = Boolean(onDelete) && row.kind !== 'ref' && !row.pend && (readOnly || (row.kind === 'take' && !row.locked));
            const own = tracks.find((x) => x.id === row.id);
            const canRedo = !readOnly && canDelete && Boolean(uploadTake) && Boolean(own);
            const profOnly = !readOnly && row.kind === 'prof';
            const rowH = canDelete || profOnly ? ACTION_ROW_H : ROW_H;
            const target = redoing === row.id; // being recorded again: silent, and nothing to change here
            return (
              <div key={row.id} className="flex border-b border-white/5" style={{ height: rowH }}>
                <div dir={textDir} className={`sticky left-0 z-20 shrink-0 px-2 py-1.5 bg-[var(--bg-surface)] border-r border-white/10 flex flex-col justify-between ${isRef ? 'border-l-4 border-l-amber-500' : 'border-l-4 border-l-emerald-500'}`} style={{ width: headW }}>
                  <div className="flex items-center gap-1 min-w-0">
                    {isRef && <Lock className="w-3 h-3 text-amber-400 shrink-0" aria-hidden />}
                    {canEdit ? (
                      <input defaultValue={row.name} maxLength={60} aria-label={t(language, 'psRename')}
                        onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== row.name) { patchRow(row.id, { name: v }, fb); onRename?.(row.id, v); } else e.target.value = row.name; }}
                        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                        className="w-full min-w-0 bg-transparent border-b border-transparent hover:border-white/20 focus:border-emerald-400 focus:outline-none text-xs font-semibold text-slate-100" />
                    ) : (
                      <div className="min-w-0">
                        {isRef && <div className="text-[11px] font-medium text-amber-400 leading-none mb-0.5">{t(language, 'psProfessor')}</div>}
                        <div className="text-xs font-semibold text-slate-100 truncate" title={row.name}>{row.name}</div>
                      </div>
                    )}
                    {row.isNew && <NewTakeChip language={language} />}
                    {!readOnly && row.locked && (
                      <span className="ms-auto text-amber-300" role="img" title={t(language, 'student.reviewedNoDelete')} aria-label={t(language, 'student.reviewedNoDelete')}><Lock className="w-3.5 h-3.5" aria-hidden /></span>
                    )}
                    {!readOnly && row.pend?.state === 'error' && (
                      <button onClick={() => setConfirmDel(row.id)} className="ms-auto text-slate-500 hover:text-red-400" title={t(language, 'delete')} aria-label={t(language, 'delete')}><Trash2 className="w-3.5 h-3.5" /></button>
                    )}
                  </div>
                  {profOnly && (
                    <p className="flex items-center gap-1 text-[11px] leading-tight text-slate-400"><Lock className="w-3 h-3 shrink-0" aria-hidden />{t(language, 'psProfOnlyDelete')}</p>
                  )}
                  {canDelete && (
                    <div className="flex items-center gap-1 min-w-0">
                      {canRedo && (
                        <button onClick={() => void startRecord(own)} disabled={recording || finishing || otherRec || pending.some((p) => p.replaces === row.id)}
                          title={t(language, 'reRecord')} className="btn-outline btn-sm flex-1 min-w-0 !px-1 !gap-1 !text-[11px] !min-h-[28px]">
                          <RotateCcw className="w-3 h-3" aria-hidden /><span className="truncate">{t(language, 'reRecord')}</span>
                        </button>
                      )}
                      <button onClick={() => setConfirmDel(row.id)} disabled={target} className="btn-danger-soft btn-sm shrink-0 !px-1.5 !gap-1 !text-[11px] !min-h-[28px]">
                        <Trash2 className="w-3 h-3 shrink-0" aria-hidden /><span>{t(language, 'delete')}</span>
                      </button>
                    </div>
                  )}
                  <div className="flex items-center gap-1">
                    {trackPlay(row.id, st === 'ready')}
                    <button onClick={() => toggleMute(row.id, fb, row.persistId)} disabled={target} aria-pressed={row.muted} title={t(language, 'psMute')}
                      aria-label={t(language, 'psMute')}
                      className={`${btn} ${row.muted ? 'bg-red-500/20 border-red-500/50 text-red-200' : 'border-white/15 text-slate-300 hover:border-white/30'}`}>M</button>
                    <button onClick={() => toggleSolo(row.id)} disabled={target} aria-pressed={!!solo[row.id]} title={t(language, 'psSolo')}
                      aria-label={t(language, 'psSolo')}
                      className={`${btn} ${solo[row.id] ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-200' : 'border-white/15 text-slate-300 hover:border-white/30'}`}>S</button>
                    <input type="range" min={0} max={1} step={0.05} value={row.volume} aria-label={t(language, 'psVolume')}
                      onChange={(e) => changeVolume(row.id, Number(e.target.value), fb, row.persistId)}
                      className={`flex-1 min-w-0 ${isRef ? 'accent-amber-500' : 'accent-emerald-500'}`} />
                  </div>
                </div>
                <div className={`relative ${blocked ? '' : 'cursor-pointer'}`} style={{ width: totalW }} onPointerDown={seekFromEvent}>
                  {st === 'loading' && !row.pend && <div className="absolute inset-0 flex items-center gap-2 px-3 text-[11px] text-slate-500"><Loader2 className="w-3.5 h-3.5 animate-spin" /><span dir={textDir}>{t(language, 'psLoadingAudio')}</span></div>}
                  {st === 'error' && !row.pend && <div className="absolute inset-0 flex items-center gap-2 px-3 text-[11px] text-red-300"><TriangleAlert className="w-3.5 h-3.5" aria-hidden />{t(language, 'psLoadFail')}</div>}
                  {st === 'ready' && w > 0 && (
                    <div className={`absolute rounded border ${dim} ${accent === 'amber' ? 'bg-amber-500/10 border-amber-500/40' : 'bg-emerald-500/10 border-emerald-500/40'}`}
                      style={{ left: row.offsetSec * pps, width: w, top: (rowH - WAVE_H) / 2, height: WAVE_H }}>
                      {!peaks && <span dir={textDir} className="absolute inset-0 flex items-center px-3 text-[11px] text-slate-400">{t(language, 'psLongTrack')}</span>}
                      {peaks && <Waveform peaks={peaks} width={w} color={accent === 'amber' ? (theme === 'light' ? '#d97706' : '#fbbf24') : (theme === 'light' ? '#059669' : '#34d399')} soft={Boolean(showPitch && voice)} />}
                      {showPitch && voice && <PitchLine voice={voice} width={w} color={waveColors(isRef ? 'teacher' : 'student', theme).line} />}
                    </div>
                  )}
                  {row.pend && (
                    <div className="absolute end-3 top-1.5 flex items-center gap-2 text-[11px] bg-[var(--bg-surface)]/90 rounded px-2 py-0.5">
                      {row.pend.state === 'uploading'
                        ? <><Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" /><span dir={textDir} className="text-slate-300">{t(language, 'psUploading')}</span></>
                        : <><TriangleAlert className="w-3.5 h-3.5 text-red-400" /><span className="text-red-300 max-w-[14rem] truncate" title={row.pend.error}>{t(language, 'psUploadFailed')}</span>
                          <button onClick={() => void doUpload(row.pend!)} className="text-emerald-300 hover:text-white flex items-center gap-1"><RotateCcw className="w-3 h-3" />{t(language, 'psRetry')}</button></>}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {recording && (
            <div className="flex border-b border-white/5 bg-red-500/5" style={{ height: ROW_H }}>
              <div dir={textDir} className="sticky left-0 z-20 shrink-0 px-2 py-1.5 bg-[var(--bg-surface)] border-r border-white/10 border-l-4 border-l-red-500 flex flex-col justify-between" style={{ width: headW }}>
                <div className={`flex items-center gap-2 text-xs font-bold ${recPaused ? 'text-amber-300' : 'text-red-400'}`}>{recPaused ? <Pause className="w-3.5 h-3.5" aria-hidden /> : <span className="rec-dot" />}{t(language, recPaused ? 'recPaused' : 'recording')}</div>
                <div className="flex items-center gap-2">
                  {recPaused && trackPlay(SO_FAR, soFar)}
                  <span className="font-mono text-xs text-white tabular-nums">{formatDuration(recElapsed)}</span>
                  <div className="flex-1 h-2 rounded bg-white/10 overflow-hidden"><div ref={meterRef} className="h-full bg-emerald-400" style={{ width: '0%' }} /></div>
                </div>
              </div>
              <div className="relative" style={{ width: totalW }}>
                <div className="absolute rounded bg-red-500/10 border border-red-500/50" style={{ left: recFrom * pps, width: Math.max(2, recElapsed * pps), top: (ROW_H - WAVE_H) / 2, height: WAVE_H }}>
                  {recRef.current && <LiveTrack voice={recRef.current.live} pps={pps} seconds={recElapsed} theme={theme} pitch={showPitch} />}
                </div>
              </div>
            </div>
          )}

          {/* Playhead: moved through a ref in requestAnimationFrame */}
          <div className="absolute top-0 bottom-0 pointer-events-none z-10" style={{ left: headW, width: 0 }}>
            <div ref={playheadRef} className="absolute top-0 bottom-0 w-px bg-rose-400 will-change-transform" style={{ transform: 'translateX(0px)' }}>
              <div className="absolute -top-0 -left-[5px] w-[11px] h-[8px] bg-rose-400" style={{ clipPath: 'polygon(0 0,100% 0,50% 100%)' }} />
            </div>
          </div>
        </div>
      </div>

      {refVoice && compareTakes.length > 0 && !recording && (
        <PitchCompare language={language} reference={{ id: refRow!.id, voice: refVoice }} takes={compareTakes} engine={eng()}
          onBeforePlay={() => { halt(); paint(); }}
          onPart={(p) => onTransport?.(p ? { action: 'play', at: p.from + (rows.find((r) => r.id === p.id)?.offsetSec || 0), only: p.id, loop: false } : { action: 'pause', at: 0, only: null, loop: false })} disabled={playing || otherRec} />
      )}

      {confirmDel && rows.some((r) => r.id === confirmDel) && (
        <ConfirmDialog language={language} danger message={deleteText || t(language, 'psConfirmDeleteTrack')} confirmLabel={t(language, 'delete')}
          onCancel={() => setConfirmDel(null)} onConfirm={() => void confirmDelete()} />
      )}
    </div>
  );
};
