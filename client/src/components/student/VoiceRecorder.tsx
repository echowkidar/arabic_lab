import React, { useEffect, useRef, useState } from 'react';
import { Mic, Pause, Square, RotateCcw, Trash2, Save, Loader2, CircleCheck, Layers } from 'lucide-react';
import { Language } from '../../types';
import { t } from '../../i18n';
import { getMicStream, stopStream } from '../../services/mediaCapture';
import { AudioAnalyzer } from '../../services/audioAnalyzer';
import { startAudioRecording, ActiveRecording, formatDuration } from '../../services/recorder';
import { holdRefresh } from '../../services/autoRefresh';
import { onRecState, pauseRecording, recordingStarted, resumeRecording } from '../../services/recordingControl';
import { uploadStudentRecording } from '../../services/api';
import { useLearnerSession, touchLearner, getLearnerSession } from '../../services/learnerSession';
import { createPracticeFromRecording } from '../../services/practiceApi';
import { openPracticeStudio } from './PracticeStudio';
import { LearnerGate } from './LearnerGate';

const MAX_SEC = 10 * 60;

interface VoiceRecorderProps {
  language: Language;
  onSaved: () => void;
}

type Phase = 'idle' | 'recording' | 'review' | 'saving';

export const VoiceRecorder: React.FC<VoiceRecorderProps> = ({ language, onSaved }) => {
  const session = useLearnerSession();
  const [phase, setPhase] = useState<Phase>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => onRecState((s) => setPaused(s === 'paused')), []);
  const [level, setLevel] = useState(0);
  const [take, setTake] = useState<{ blob: Blob; url: string; durationSec: number } | null>(null);
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [savedRec, setSavedRec] = useState<{ id: string } | null>(null);
  const [layering, setLayering] = useState(false);
  const [needPin, setNeedPin] = useState(false);

  const streamRef = useRef<MediaStream | null>(null);
  const recRef = useRef<ActiveRecording | null>(null);
  const recordingEndedRef = useRef<(() => void) | null>(null);
  const analyzerRef = useRef<AudioAnalyzer | null>(null);
  const timerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const releaseMic = () => {
    recordingEndedRef.current?.();
    recordingEndedRef.current = null;
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    analyzerRef.current?.stop();
    analyzerRef.current = null;
    stopStream(streamRef.current);
    streamRef.current = null;
    setLevel(0);
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => () => {
    recRef.current?.cancel();
    releaseMic();
    if (take) URL.revokeObjectURL(take.url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A take that is not saved yet must survive: no automatic app refresh.
  useEffect(() => {
    holdRefresh('recorder', phase !== 'idle');
    return () => holdRefresh('recorder', false);
  }, [phase]);

  // Keep the 5-minute idle lock from firing mid-recording / while reviewing a take.
  useEffect(() => {
    if (phase === 'idle') return;
    touchLearner();
    const id = window.setInterval(touchLearner, 20000);
    return () => clearInterval(id);
  }, [phase]);

  const start = async () => {
    setError(null);
    setSavedRec(null);
    try {
      const stream = await getMicStream();
      if (!mountedRef.current) { stopStream(stream); return; }
      streamRef.current = stream;
      const analyzer = new AudioAnalyzer();
      analyzer.start(stream, setLevel);
      analyzerRef.current = analyzer;
      const rec = startAudioRecording(stream);
      recRef.current = rec;
      recordingEndedRef.current = recordingStarted(rec);
      setElapsed(0);
      setPhase('recording');
      timerRef.current = window.setInterval(() => {
        const s = Math.floor(rec.elapsedMs() / 1000);
        setElapsed(s);
        if (s >= MAX_SEC) void stop();
      }, 250);
    } catch {
      setError(t(language, 'micUnavailable'));
    }
  };

  const stop = async () => {
    const rec = recRef.current;
    recRef.current = null;
    if (!rec) return;
    const { blob, durationSec } = await rec.stop();
    releaseMic();
    if (take) URL.revokeObjectURL(take.url);
    setTake({ blob, url: URL.createObjectURL(blob), durationSec });
    setPhase('review');
  };

  const layerAnother = async () => {
    if (!savedRec) return;
    setLayering(true);
    setError(null);
    try {
      const s = await createPracticeFromRecording(savedRec.id);
      touchLearner();
      setSavedRec(null);
      openPracticeStudio(s.id);
    } catch (e: any) { setError(e.message); }
    finally { setLayering(false); }
  };

  const discard = () => {
    if (take) URL.revokeObjectURL(take.url);
    setTake(null);
    setTitle('');
    setPhase('idle');
  };

  const save = async () => {
    if (!take) return;
    if (!getLearnerSession()) { setNeedPin(true); return; }
    setPhase('saving');
    setError(null);
    try {
      const saved = await uploadStudentRecording(take.blob, title.trim() || `${t(language, 'voiceRecorder')} ${new Date().toLocaleString()}`, take.durationSec);
      touchLearner();
      URL.revokeObjectURL(take.url);
      setTake(null);
      setTitle('');
      setPhase('idle');
      setSavedRec({ id: saved.id });
      onSaved();
    } catch (e: any) {
      setError(e.message);
      setPhase('review');
      if (e.code === 'PIN_EXPIRED' || e.code === 'PIN_REQUIRED') setNeedPin(true);
    }
  };

  const pct = Math.min(100, (elapsed / MAX_SEC) * 100);

  return (
    <div className="glass-panel p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Mic className="w-5 h-5 text-slate-400" aria-hidden />
          <h3 className="text-base font-semibold text-white">{t(language, 'voiceRecorder')}</h3>
        </div>
        <span className="text-[11px] text-slate-500">{t(language, 'maxLength')}</span>
      </div>
      <p className="text-xs text-slate-400">{t(language, 'recorderHint')}</p>

      {phase === 'idle' && (
        <div className="flex flex-col items-center py-4">
          <button onClick={start} aria-label={t(language, 'startRecording')}
            className="btn-danger btn-lg">
            <Mic className="w-5 h-5" aria-hidden /><span>{t(language, 'startRecording')}</span>
          </button>
          {savedRec && (
            <div className="mt-3 flex flex-col items-center gap-2">
              <span className="text-xs text-emerald-300 flex items-center gap-1.5"><CircleCheck className="w-4 h-4" aria-hidden />{t(language, 'saved')}</span>
              <button onClick={() => void layerAnother()} disabled={layering} className="btn-outline">
                {layering ? <Loader2 className="w-4 h-4 animate-spin" /> : <Layers className="w-4 h-4" />}<span>{t(language, 'recordAnotherOver')}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {phase === 'recording' && (
        <div className="flex flex-col items-center py-3 gap-3">
          <div className={`flex items-center gap-2 font-bold text-sm ${paused ? 'text-amber-300' : 'text-red-400'}`}>{paused ? <Pause className="w-4 h-4" aria-hidden /> : <span className="rec-dot" />}{t(language, paused ? 'recPaused' : 'recording')}</div>
          <div className="text-4xl font-mono font-black text-white tabular-nums">{formatDuration(elapsed)}</div>
          {/* live input level */}
          <div className="flex items-end gap-1 h-10" aria-hidden>
            {Array.from({ length: 24 }).map((_, i) => {
              const h = Math.max(6, Math.min(100, level * (0.55 + ((i * 37) % 10) / 20)));
              return <div key={i} className="w-1.5 rounded-sm bg-emerald-400/90 transition-all duration-100" style={{ height: `${h}%` }} />;
            })}
          </div>
          <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden"><div className="h-full bg-red-500" style={{ width: `${pct}%` }} /></div>
          <div className="flex flex-wrap justify-center gap-2">
            <button onClick={paused ? resumeRecording : pauseRecording} className="btn-outline btn-lg">
              {paused ? <Mic className="w-4 h-4" aria-hidden /> : <Pause className="w-4 h-4" aria-hidden />}<span>{t(language, paused ? 'recContinue' : 'recPause')}</span>
            </button>
            <button onClick={() => void stop()} className="btn-danger btn-lg"><Square className="w-4 h-4" /><span>{t(language, 'finishRecording')}</span></button>
          </div>
        </div>
      )}

      {(phase === 'review' || phase === 'saving') && take && (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>{t(language, 'duration')}: <strong className="text-white font-mono">{formatDuration(take.durationSec)}</strong></span>
          </div>
          <audio src={take.url} controls className="w-full" />
          <label className="block">
            <span className="field-label">{t(language, 'title')}</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder={t(language, 'titlePlaceholder')}
              className="input" />
          </label>

          {needPin && !session && (
            <LearnerGate language={language} onUnlocked={() => { setNeedPin(false); void save(); }} />
          )}

          <div className="flex flex-wrap gap-2">
            <button onClick={save} disabled={phase === 'saving'} className="btn-primary">
              {phase === 'saving' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>{phase === 'saving' ? t(language, 'saving') : t(language, 'save')}</span>
            </button>
            <button onClick={() => { discard(); void start(); }} disabled={phase === 'saving'} className="btn-outline"><RotateCcw className="w-4 h-4" /><span>{t(language, 'reRecord')}</span></button>
            <button onClick={discard} disabled={phase === 'saving'} className="btn-ghost"><Trash2 className="w-4 h-4" /><span>{t(language, 'discard')}</span></button>
          </div>
        </div>
      )}

      {error && <div className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">{error}</div>}
    </div>
  );
};
