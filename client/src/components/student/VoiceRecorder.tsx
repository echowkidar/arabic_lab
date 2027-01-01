import React, { useEffect, useRef, useState } from 'react';
import { Mic, Pause, Square, RotateCcw, Trash2, Save, Loader2, CircleCheck, Layers } from 'lucide-react';
import { Language } from '../../types';
import { t } from '../../i18n';
import { getMicStream, stopStream } from '../../services/mediaCapture';
import { startAudioRecording, ActiveRecording, formatDuration } from '../../services/recorder';
import { holdRefresh } from '../../services/autoRefresh';
import { CallRecordingEnd, getRecState, onRecState, pauseRecording, recordingStarted, RecorderCard, resumeRecording, setRecorderCard } from '../../services/recordingControl';
import { saveVoiceRecording, startVoiceRecording } from '../../services/voiceRecorder';
import { uploadStudentRecording } from '../../services/api';
import { useLearnerSession, touchLearner, getLearnerSession } from '../../services/learnerSession';
import { createPracticeFromRecording, MAX_PRACTICE_TRACKS } from '../../services/practiceApi';
import { openPracticeStudio } from './PracticeStudio';
import { LearnerGate } from './LearnerGate';
import { LiveWave } from '../common/LiveWave';
import { SoundWave } from '../common/SoundWave';
import type { Activity } from '../common/MultitrackView';
import { LocalTrack, makeLocalTrack, TrackPractice } from './TrackPractice';

const MAX_SEC = 10 * 60;

interface VoiceRecorderProps {
  language: Language;
  onSaved: () => void;
  /** Tracks are on screen: they need the whole width. */
  onTracks: (shown: boolean) => void;
}

type Phase = 'idle' | 'recording' | 'review' | 'saving';

export const VoiceRecorder: React.FC<VoiceRecorderProps> = ({ language, onSaved, onTracks }) => {
  const session = useLearnerSession();
  const [phase, setPhase] = useState<Phase>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => onRecState((s) => setPaused(s === 'paused')), []);
  const [micStream, setMicStream] = useState<MediaStream | null>(null);
  const reviewRef = useRef<HTMLAudioElement>(null);
  const [take, setTake] = useState<{ blob: Blob; url: string; durationSec: number } | null>(null);
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [savedRec, setSavedRec] = useState<{ id: string } | null>(null);
  const [layering, setLayering] = useState(false);
  const [needPin, setNeedPin] = useState(false);
  // The professor started this one from a call: both voices. Either of them can pause and stop it.
  const [fromCall, setFromCall] = useState(false);
  const fromCallRef = useRef(false);
  const onEndRef = useRef<((how: CallRecordingEnd) => void) | null>(null);
  // What the professor recorded, and the student's own takes under it. Not saved yet.
  const [tracks, setTracks] = useState<LocalTrack[]>([]);
  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
  const [activity, setActivity] = useState<Activity>('idle');
  // The professor may delete the last track while a take is being recorded under it: that goes on.
  const hasTracks = tracks.length > 0 || activity === 'recording';
  useEffect(() => { onTracks(hasTracks); }, [hasTracks, onTracks]);
  const [savingTracks, setSavingTracks] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const recRef = useRef<ActiveRecording | null>(null);
  const recordingEndedRef = useRef<(() => void) | null>(null);
  const timerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const releaseMic = () => {
    recordingEndedRef.current?.();
    recordingEndedRef.current = null;
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    stopStream(streamRef.current);
    streamRef.current = null;
    setMicStream(null);
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => () => {
    const rec = recRef.current;
    if (rec && fromCallRef.current) void rec.stop().then(({ blob }) => { if (blob.size > 0) void saveVoiceRecording(blob); });
    else rec?.cancel();
    releaseMic();
    if (take) URL.revokeObjectURL(take.url);
    tracksRef.current.forEach((x) => URL.revokeObjectURL(x.url));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A take that is not saved yet must survive: no automatic app refresh.
  // The professor's recordings are in Downloads already: alone they do not hold it back for ever.
  const unsaved = phase !== 'idle' || activity !== 'idle' || savingTracks || tracks.some((x) => !x.inDownloads);
  useEffect(() => {
    holdRefresh('recorder', unsaved);
    return () => holdRefresh('recorder', false);
  }, [unsaved]);

  // Keep the 5-minute idle lock from firing mid-recording / while reviewing a take.
  // Not for a call recording: nobody may be at the screen, and the computer is shared.
  useEffect(() => {
    if (phase === 'idle' || fromCall) return;
    touchLearner();
    const id = window.setInterval(touchLearner, 20000);
    return () => clearInterval(id);
  }, [phase, fromCall]);

  const start = async () => {
    setError(null);
    setSavedRec(null);
    try {
      const stream = await getMicStream();
      if (!mountedRef.current || recRef.current) { stopStream(stream); return; } // closed, or the professor was faster
      streamRef.current = stream;
      setMicStream(stream);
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

  const review = (blob: Blob, durationSec: number) => {
    releaseMic();
    if (take) URL.revokeObjectURL(take.url);
    setTake({ blob, url: URL.createObjectURL(blob), durationSec });
    setPhase('review');
  };

  const stop = async () => {
    const rec = recRef.current;
    recRef.current = null;
    if (!rec) return;
    const { blob, durationSec } = await rec.stop();
    review(blob, durationSec);
  };

  // The same recorder, started by the professor during a call.
  const fromCallNow = (on: boolean) => { fromCallRef.current = on; setFromCall(on); };
  const startFromCall: RecorderCard['start'] = (getVoices, onRunning, onEnd) => {
    if (phase !== 'idle' || savingTracks || tracks.length >= MAX_PRACTICE_TRACKS || recRef.current || getRecState() !== 'off') return 'busy';
    const rec = startVoiceRecording(getVoices, onRunning);
    recRef.current = rec;
    onEndRef.current = onEnd;
    recordingEndedRef.current = recordingStarted(rec);
    fromCallNow(true);
    setError(null);
    setSavedRec(null);
    setElapsed(0);
    setMicStream(rec.sound);
    setPhase('recording');
    timerRef.current = window.setInterval(() => setElapsed(Math.floor(rec.elapsedMs() / 1000)), 250);
    cardRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return 'started';
  };
  const stopFromCall = async () => {
    const rec = recRef.current;
    recRef.current = null;
    if (!rec) return;
    const onEnd = onEndRef.current;
    onEndRef.current = null;
    const { blob, durationSec } = await rec.stop();
    releaseMic();
    fromCallNow(false);
    setPhase('idle');
    if (blob.size === 0) { onEnd?.('failed'); return; }
    // After what is there already, so two recordings never sound at the same time.
    const track = makeLocalTrack(blob, {
      name: `${t(language, 'core.trkCall')} ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
      offsetSec: tracksRef.current.reduce((end, x) => Math.max(end, x.offsetSec + x.durationSec), 0),
      durationSec,
      fromProfessor: true,
    });
    setTracks((l) => [...l, track]);
    let how: CallRecordingEnd = 'failed';
    try {
      how = await saveVoiceRecording(blob);
      if (how === 'saved') setTracks((l) => l.map((x) => (x.id === track.id ? { ...x, inDownloads: true } : x)));
    } catch (e) {
      console.error('Saving the recording failed:', e);
    }
    onEnd?.(how);
  };
  const forCall: RecorderCard = { start: startFromCall, stop: () => { void stopFromCall(); } };
  const forCallRef = useRef(forCall);
  forCallRef.current = forCall;
  useEffect(() => setRecorderCard({
    start: (...args) => forCallRef.current.start(...args),
    stop: () => forCallRef.current.stop(),
  }), []);

  const clearTracks = () => {
    tracksRef.current.forEach((x) => URL.revokeObjectURL(x.url));
    setTracks([]);
    setActivity('idle');
    setSavingTracks(false);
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
    <div ref={cardRef} className="glass-panel p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Mic className="w-5 h-5 text-slate-400" aria-hidden />
          <h3 className="text-base font-semibold text-white">{t(language, 'voiceRecorder')}</h3>
        </div>
        {!fromCall && !hasTracks && <span className="text-[11px] text-slate-500">{t(language, 'maxLength')}</span>}
      </div>
      {!hasTracks && <p className="text-xs text-slate-400">{t(language, 'recorderHint')}</p>}

      {phase === 'idle' && !hasTracks && (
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
          {micStream && <LiveWave language={language} stream={micStream} paused={paused} />}
          {fromCall
            ? <p className="text-sm text-slate-200 text-center" role="status">{t(language, 'core.recByProfessor')}</p>
            : <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden"><div className="h-full bg-red-500" style={{ width: `${pct}%` }} /></div>}
          <div className="flex flex-wrap justify-center gap-2">
            <button onClick={paused ? resumeRecording : pauseRecording} className="btn-outline btn-lg">
              {paused ? <Mic className="w-4 h-4" aria-hidden /> : <Pause className="w-4 h-4" aria-hidden />}<span>{t(language, paused ? 'recContinue' : 'recPause')}</span>
            </button>
            <button onClick={() => void (fromCall ? stopFromCall() : stop())} className="btn-danger btn-lg"><Square className="w-4 h-4" /><span>{t(language, fromCall ? 'core.recStopSave' : 'finishRecording')}</span></button>
          </div>
        </div>
      )}

      {(phase === 'review' || phase === 'saving') && take && (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>{t(language, 'duration')}: <strong className="text-white font-mono">{formatDuration(take.durationSec)}</strong></span>
          </div>
          <SoundWave key={take.url} language={language} src={take.url} media={reviewRef} tone="student" onSeek={(s) => { if (reviewRef.current) reviewRef.current.currentTime = s; }} />
          <audio ref={reviewRef} src={take.url} controls className="w-full" />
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

      {hasTracks && (
        <TrackPractice language={language} tracks={tracks} setTracks={setTracks} onDone={clearTracks} onActivity={setActivity} onSaving={setSavingTracks} />
      )}

      {error && <div className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">{error}</div>}
    </div>
  );
};
