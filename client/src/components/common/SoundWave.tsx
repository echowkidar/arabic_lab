import React, { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Language } from '../../types';
import { t } from '../../i18n';
import { analyzeVoice, VoiceAnalysis } from '../../services/pitch';
import { drawBars, drawPitch, prepareCanvas, WaveTone, waveColors } from '../../services/drawWave';
import { useTheme } from '../../services/theme';
import { useWidth } from '../../services/useWidth';

const VIEW_SEC = 8;      // the part around the playhead: short enough to see the melody
const MAIN_H = 84;
const STRIP_H = 22;
const MAX_SEC = 15 * 60; // decoding longer files would fill a lab PC's memory
const MAX_BYTES = 80 * 1024 * 1024;

class TooLong extends Error {}

/** Decodes only the sound, at a low rate: enough for a picture and light on memory. */
async function analyzeUrl(url: string, signal: AbortSignal): Promise<VoiceAnalysis | null> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (Number(res.headers.get('content-length') || 0) > MAX_BYTES) { void res.body?.cancel(); throw new TooLong(); }
  const data = await res.arrayBuffer();
  const buffer = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(data);
  if (signal.aborted) return null;
  if (buffer.duration > MAX_SEC) throw new TooLong();
  return analyzeVoice(buffer, () => signal.aborted);
}

interface SoundWaveProps {
  language: Language;
  src: string;
  /** The player this picture belongs to: it is followed, and moved when the wave is clicked. */
  media: React.RefObject<HTMLMediaElement | null>;
  durationSec?: number;
  tone?: WaveTone;
  /** Not given = the wave only follows the player. */
  onSeek?: (sec: number) => void;
  /** Wait for the first play: the wave needs the whole file, and a class that opens its
   *  pages together must not download every file at once. */
  whenPlayed?: boolean;
}

/** Sound wave and pitch line of a file, moving with its player. */
export const SoundWave: React.FC<SoundWaveProps> = ({ language, src, media, durationSec = 0, tone = 'teacher', onSeek, whenPlayed = false }) => {
  const [theme] = useTheme();
  const [voice, setVoice] = useState<VoiceAnalysis | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'long' | 'none'>('loading');
  const boxRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLCanvasElement>(null);
  const stripRef = useRef<HTMLCanvasElement>(null);
  const markRef = useRef<HTMLDivElement>(null);
  const viewStart = useRef(0);
  const width = useWidth(boxRef);

  const [wanted, setWanted] = useState(!whenPlayed);
  useEffect(() => {
    const el = media.current;
    if (wanted || !el) return;
    const start = () => setWanted(true);
    if (!el.paused) { start(); return; }
    el.addEventListener('play', start);
    return () => el.removeEventListener('play', start);
  }, [wanted, media]);

  useEffect(() => {
    setVoice(null);
    if (durationSec > MAX_SEC) { setState('long'); return; }
    setState('loading');
    if (!wanted) return;
    const abort = new AbortController();
    analyzeUrl(src, abort.signal)
      .then((v) => { if (v && !abort.signal.aborted) { setVoice(v); setState('ready'); } })
      .catch((e) => { if (!abort.signal.aborted) setState(e instanceof TooLong ? 'long' : 'none'); });
    return () => abort.abort();
  }, [src, durationSec, wanted]);

  const long = Boolean(voice && voice.duration > VIEW_SEC * 1.25);

  useEffect(() => {
    if (!voice || !long || !stripRef.current || width === 0) return;
    const g = prepareCanvas(stripRef.current, width, STRIP_H);
    if (g) drawBars(g, voice, 0, voice.duration, { x: 0, w: width, top: 0, h: STRIP_H }, waveColors(tone, theme).bar);
  }, [voice, long, width, tone, theme]);

  useEffect(() => {
    const canvas = mainRef.current;
    if (!voice || !canvas || width === 0) return;
    const colors = waveColors(tone, theme);
    const span = long ? VIEW_SEC : Math.max(1, voice.duration);
    const area = { x: 0, w: width, top: 0, h: MAIN_H };
    let frame = 0;
    let drawn = -1;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const now = Math.min(media.current?.currentTime || 0, voice.duration);
      if (now === drawn) return;
      drawn = now;
      const t0 = long ? Math.max(0, Math.min(voice.duration - span, now - span * 0.35)) : 0;
      viewStart.current = t0;
      const g = prepareCanvas(canvas, width, MAIN_H);
      if (!g) return;
      drawBars(g, voice, t0, t0 + span, area, colors.bar);
      drawPitch(g, voice, t0, t0 + span, area, colors.line);
      g.fillStyle = theme === 'light' ? '#e11d48' : '#fb7185';
      g.fillRect(((now - t0) / span) * width - 0.75, 0, 1.5, MAIN_H);
      if (markRef.current) markRef.current.style.transform = `translateX(${(now / voice.duration) * width}px)`;
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [voice, long, width, tone, theme, media]);

  const seekAt = (e: React.MouseEvent, from: number, span: number) => {
    if (!onSeek || !voice) return;
    const box = e.currentTarget.getBoundingClientRect();
    onSeek(Math.max(0, Math.min(voice.duration - 0.05, from + ((e.clientX - box.left) / box.width) * span)));
  };

  if (state === 'none') return null; // no sound track, or a format the browser cannot read
  if (state === 'long') return <p className="text-[11px] text-slate-500">{t(language, 'wave.tooLong')}</p>;

  const cursor = onSeek ? 'cursor-pointer' : '';
  return (
    // Time runs left to right in every language, like the player's own bar.
    <div dir="ltr" className="rounded-lg bg-black/20 ring-1 ring-white/10 overflow-hidden" role="img" aria-label={t(language, 'wave.label')}>
      <div ref={boxRef} className="relative" style={{ height: MAIN_H }}>
        {voice
          ? <canvas ref={mainRef} className={`block w-full h-full ${cursor}`} onClick={(e) => seekAt(e, viewStart.current, long ? VIEW_SEC : Math.max(1, voice.duration))} />
          : <div className="absolute inset-0 flex items-center justify-center gap-2 text-[11px] text-slate-500">{wanted && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />}{t(language, wanted ? 'wave.loading' : 'wave.onPlay')}</div>}
      </div>
      {voice && long && (
        <div className={`relative border-t border-white/10 ${cursor}`} style={{ height: STRIP_H }} onClick={(e) => seekAt(e, 0, voice.duration)}>
          <canvas ref={stripRef} className="block w-full h-full" />
          <div ref={markRef} className="absolute inset-y-0 left-0 w-0.5 bg-rose-400 pointer-events-none" />
        </div>
      )}
      {voice && (
        <div dir="auto" className="px-2.5 py-1 border-t border-white/10 flex items-center gap-1.5 text-[11px] text-slate-400">
          <span className="w-4 h-0.5 rounded-full shrink-0" style={{ background: waveColors(tone, theme).line }} aria-hidden />
          {t(language, voice.median ? 'wave.pitchLine' : 'wave.noVoice')}
        </div>
      )}
    </div>
  );
};
