import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ListMusic, Play, Square, WandSparkles } from 'lucide-react';
import { Language } from '../../types';
import { t, tf } from '../../i18n';
import { alignTake, compareVoices, VoiceAnalysis } from '../../services/pitch';
import { drawBars, drawPitch, prepareCanvas, waveColors } from '../../services/drawWave';
import type { ClipPlayer, MultitrackEngine } from '../../services/multitrack';
import { useTheme } from '../../services/theme';
import { useWidth } from '../../services/useWidth';

const WAVE_H = 44;
const PITCH_H = 150;
const HEIGHT = WAVE_H * 2 + PITCH_H;
const MARGIN_SEC = 0.4;
const MIN_PPS = 45; // long takes scroll sideways rather than being squeezed flat

export interface CompareTake { id: string; name: string; offsetSec: number; voice: VoiceAnalysis }

interface PitchCompareProps {
  language: Language;
  reference: { id: string; voice: VoiceAnalysis };
  takes: CompareTake[];
  engine: MultitrackEngine;
  /** Called before a part is played, so the main player can pause. */
  onBeforePlay: () => void;
  /** A part begins (track, seconds into it), or null: it is quiet again. */
  onPart?: (part: { id: string; from: number } | null) => void;
  disabled?: boolean;
}

type Playing = 'teacher' | 'student' | 'both';

/** The professor's and the student's melody drawn over each other. */
export const PitchCompare: React.FC<PitchCompareProps> = ({ language, reference, takes, engine, onBeforePlay, onPart, disabled }) => {
  const [theme] = useTheme();
  const [picked, setPicked] = useState<string | null>(null);
  const take = takes.find((x) => x.id === picked) || takes[takes.length - 1];
  const auto = useMemo(() => alignTake(reference.voice, take.voice, take.offsetSec), [reference.voice, take.voice, take.offsetSec]);
  const [shift, setShift] = useState({ take: '', sec: 0 });
  const moved = shift.take === take.id ? shift.sec : 0;
  const lag = auto + moved;
  const match = useMemo(() => compareVoices(reference.voice, take.voice, lag), [reference.voice, take.voice, lag]);

  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const boxW = useWidth(boxRef);
  const t0 = lag - MARGIN_SEC;
  const span = take.voice.duration + MARGIN_SEC * 2;
  const width = Math.min(12000, Math.max(boxW, Math.round(span * MIN_PPS)));

  useEffect(() => {
    if (!canvasRef.current || boxW === 0) return;
    const g = prepareCanvas(canvasRef.current, width, HEIGHT);
    if (!g) return;
    const teacher = waveColors('teacher', theme), student = waveColors('student', theme);
    g.strokeStyle = theme === 'light' ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.08)';
    g.lineWidth = 1;
    for (const y of [WAVE_H, WAVE_H + PITCH_H / 2, WAVE_H + PITCH_H]) { g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(width, y + 0.5); g.stroke(); }
    const middle = { x: 0, w: width, top: WAVE_H, h: PITCH_H };
    drawBars(g, reference.voice, t0, t0 + span, { x: 0, w: width, top: 0, h: WAVE_H }, teacher.bar);
    drawBars(g, take.voice, t0 - lag, t0 - lag + span, { x: 0, w: width, top: WAVE_H + PITCH_H, h: WAVE_H }, student.bar);
    drawPitch(g, reference.voice, t0, t0 + span, middle, teacher.line, match.baseRef, 5);
    drawPitch(g, take.voice, t0 - lag, t0 - lag + span, middle, student.line, match.baseTake, 2.5);
  }, [reference.voice, take.voice, lag, t0, span, width, boxW, theme, match]);

  // ---- listening to just this part ----
  const [playing, setPlaying] = useState<Playing | null>(null);
  const clip = useRef<ClipPlayer | null>(null);
  const stop = () => { if (clip.current) onPart?.(null); clip.current?.stop(); clip.current = null; setPlaying(null); };
  useEffect(() => () => { clip.current?.stop(); clip.current = null; }, [take.id, reference.id]);
  useEffect(() => { if (disabled) stop(); }, [disabled]);

  const play = (what: Playing) => {
    if (playing === what) { stop(); return; }
    stop();
    onBeforePlay();
    const teacher = () => ({ id: reference.id, from: Math.max(0, lag), dur: Math.min(reference.voice.duration, lag + take.voice.duration) - Math.max(0, lag), at: Math.max(0, lag) });
    const student = () => ({ id: take.id, from: 0, dur: take.voice.duration, at: lag });
    const queue = what === 'teacher' ? [teacher()] : what === 'student' ? [student()] : [teacher(), student()];
    const next = () => {
      const part = queue.shift();
      if (!part) { clip.current = null; setPlaying(null); onPart?.(null); return; }
      if (part.dur <= 0.05) { next(); return; }
      onPart?.({ id: part.id, from: part.from });
      clip.current = engine.playClip(part.id, part.from, part.dur, next);
      clipAt.current = part.at;
    };
    setPlaying(what);
    next();
  };
  const clipAt = useRef(0);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const move = () => {
      frame = requestAnimationFrame(move);
      if (!headRef.current || !clip.current) return;
      const x = ((clipAt.current + clip.current.time() - t0) / span) * width;
      headRef.current.style.transform = `translateX(${x}px)`;
      const box = boxRef.current;
      if (box && (x > box.scrollLeft + box.clientWidth - 40 || x < box.scrollLeft)) box.scrollLeft = Math.max(0, x - 60);
    };
    move();
    return () => cancelAnimationFrame(frame);
  }, [playing, t0, span, width]);

  const nudge = (d: number) => setShift({ take: take.id, sec: Math.round((moved + d) * 100) / 100 });
  const playBtn = (what: Playing, label: string, icon: React.ReactNode) => (
    <button type="button" onClick={() => play(what)} disabled={disabled} aria-pressed={playing === what} className="btn-outline btn-sm">
      {playing === what ? <Square className="w-3.5 h-3.5" aria-hidden /> : icon}<span>{label}</span>
    </button>
  );
  const key = (tone: 'teacher' | 'student', label: string) => (
    <span className="inline-flex items-center gap-1.5"><span className="w-5 h-1 rounded-full" style={{ background: waveColors(tone, theme).line }} aria-hidden />{label}</span>
  );

  return (
    <section className="glass-panel p-4 space-y-3" aria-label={t(language, 'wave.compareTitle')}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h4 className="text-sm font-semibold text-slate-100">{t(language, 'wave.compareTitle')}</h4>
        {takes.length > 1 && (
          <select value={take.id} onChange={(e) => setPicked(e.target.value)} className="input w-auto max-w-[14rem]" aria-label={t(language, 'wave.takeToCompare')}>
            {takes.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        )}
        <span className="ms-auto text-sm text-slate-300" role="status">
          {match.percent == null ? <span className="text-xs text-slate-400">{t(language, 'wave.tooLittleVoice')}</span>
            : <>{t(language, 'wave.match')}: <strong className={`text-lg tabular-nums ${match.percent >= 70 ? 'text-emerald-300' : match.percent >= 40 ? 'text-amber-300' : 'text-red-300'}`}>{match.percent}%</strong></>}
        </span>
      </div>

      <div dir="ltr" ref={boxRef} className="overflow-x-auto rounded-lg bg-black/20 ring-1 ring-white/10">
        <div className="relative" style={{ width, height: HEIGHT }}>
          <canvas ref={canvasRef} className="block" style={{ width, height: HEIGHT }} role="img" aria-label={t(language, 'wave.compareTitle')} />
          <div ref={headRef} className={`absolute inset-y-0 left-0 w-0.5 bg-rose-400 pointer-events-none ${playing ? '' : 'hidden'}`} />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {playBtn('teacher', t(language, 'psProfessor'), <Play className="w-3.5 h-3.5 text-amber-400" aria-hidden />)}
        {playBtn('student', take.name, <Play className="w-3.5 h-3.5 text-emerald-400" aria-hidden />)}
        {playBtn('both', t(language, 'wave.playBoth'), <ListMusic className="w-3.5 h-3.5" aria-hidden />)}
        <div className="flex items-center gap-1 ms-auto" role="group" aria-label={t(language, 'wave.move')} dir="ltr">
          <button type="button" onClick={() => nudge(-0.1)} className="btn-icon btn-sm" title={t(language, 'wave.earlier')} aria-label={t(language, 'wave.earlier')}><ChevronLeft className="w-3.5 h-3.5" /></button>
          <span className="text-[11px] text-slate-400 tabular-nums w-14 text-center">{tf(language, 'wave.seconds', { n: `${moved > 0 ? '+' : ''}${moved.toFixed(1)}` })}</span>
          <button type="button" onClick={() => nudge(0.1)} className="btn-icon btn-sm" title={t(language, 'wave.later')} aria-label={t(language, 'wave.later')}><ChevronRight className="w-3.5 h-3.5" /></button>
          <button type="button" onClick={() => setShift({ take: '', sec: 0 })} disabled={moved === 0} className="btn-icon btn-sm" title={t(language, 'wave.autoAlign')} aria-label={t(language, 'wave.autoAlign')}><WandSparkles className="w-3.5 h-3.5" /></button>
        </div>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-400">
        {key('teacher', t(language, 'psProfessor'))}{key('student', take.name)}
        <span>{t(language, 'wave.compareHint')}</span>
      </div>
    </section>
  );
};
