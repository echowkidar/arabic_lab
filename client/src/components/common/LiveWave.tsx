import React, { useEffect, useRef } from 'react';
import { Language } from '../../types';
import { t } from '../../i18n';
import { LiveVoice } from '../../services/liveVoice';
import { drawLive, prepareCanvas, waveColors } from '../../services/drawWave';
import { useTheme } from '../../services/theme';
import { useWidth } from '../../services/useWidth';

const VIEW_SEC = 6;
const HEIGHT = 96;

/** Sound wave and pitch of the voice being recorded, live. */
export const LiveWave: React.FC<{ language: Language; stream: MediaStream; paused?: boolean }> = ({ language, stream, paused = false }) => {
  const [theme] = useTheme();
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const voiceRef = useRef<LiveVoice | null>(null);
  const width = useWidth(boxRef);

  useEffect(() => {
    const voice = new LiveVoice(stream);
    voiceRef.current = voice;
    return () => { voice.stop(); voiceRef.current = null; };
  }, [stream]);

  useEffect(() => { voiceRef.current?.setPaused(paused); }, [paused, stream]);

  useEffect(() => {
    if (width === 0) return;
    const colors = waveColors('student', theme);
    let frame = 0;
    let drawn = -1;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const voice = voiceRef.current;
      if (!voice || !canvasRef.current || voice.points.length === drawn) return;
      drawn = voice.points.length;
      const g = prepareCanvas(canvasRef.current, width, HEIGHT);
      if (!g) return;
      const t0 = Math.max(0, voice.time - VIEW_SEC);
      drawLive(g, voice.points, voice.median, t0, t0 + VIEW_SEC, { x: 0, w: width, top: 0, h: HEIGHT }, colors);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [width, theme, stream]);

  return (
    <div dir="ltr" className="w-full rounded-lg bg-black/20 ring-1 ring-white/10 overflow-hidden" role="img" aria-label={t(language, 'wave.label')}>
      <div ref={boxRef} style={{ height: HEIGHT }}><canvas ref={canvasRef} className="block w-full h-full" /></div>
      <div dir="auto" className="px-2.5 py-1 border-t border-white/10 flex items-center gap-1.5 text-[11px] text-slate-400">
        <span className="w-4 h-0.5 rounded-full shrink-0" style={{ background: waveColors('student', theme).line }} aria-hidden />{t(language, 'wave.pitchLine')}
      </div>
    </div>
  );
};
