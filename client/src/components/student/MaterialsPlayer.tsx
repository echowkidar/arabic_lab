import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Library, Play, Pause, Square, SkipBack, SkipForward, Repeat1, ListVideo, Loader2, Radio, TriangleAlert, RefreshCw, Lock, Maximize2, AudioWaveform } from 'lucide-react';
import { Language, SharedMaterial } from '../../types';
import { t } from '../../i18n';
import { listMySharedMedia, getPlaybackUrl } from '../../services/api';
import { formatDuration } from '../../services/recorder';
import { ensureFiniteDuration, safeDuration } from '../../services/mediaDuration';
import { FileKindIcon, FILE_TYPE_LABEL, fileTypeOf } from '../common/FileKindIcon';
import { socket } from '../../services/socket';
import { SharedDocuments } from './SharedDocuments';
import { SoundWave } from '../common/SoundWave';
import { LedAction } from '../../services/teacherLed';
import { getLearnerSession, touchLearner } from '../../services/learnerSession';
import { createMyPracticeSession } from '../../services/practiceApi';
import { focusLearnerGate, openPracticeStudio } from './PracticeStudio';

interface MaterialsPlayerProps {
  language: Language;
  onNewMaterial?: () => void;
  /** In a call with the professor: both control a self-paced file, in step. */
  professorInCall?: boolean;
}

const SPEEDS = [0.5, 0.75, 1, 1.25];

export const MaterialsPlayer: React.FC<MaterialsPlayerProps> = ({ language, onNewMaterial, professorInCall = false }) => {
  const [allItems, setAllItems] = useState<SharedMaterial[]>([]);
  const items = useMemo(() => allItems.filter((i) => i.media.kind !== 'DOCUMENT'), [allItems]);
  const docs = useMemo(() => allItems.filter((i) => i.media.kind === 'DOCUMENT'), [allItems]);
  const [index, setIndex] = useState(0);
  const [url, setUrl] = useState<string | null>(null);
  const [loadingUrl, setLoadingUrl] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);
  const resumeRef = useRef<{ time: number; play: boolean } | null>(null);
  const resignedRef = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [cur, setCur] = useState(0);
  const [dur, setDur] = useState(0);
  const [rate, setRate] = useState(1);
  const [repeatOne, setRepeatOne] = useState(false);
  const [continuous, setContinuous] = useState(true);
  const mediaRef = useRef<HTMLVideoElement | null>(null);
  // Our own controls sit under the video; in full screen the browser's controls
  // take over (play/pause/seek only in self-paced mode, the professor leads otherwise).
  const [isFullscreen, setIsFullscreen] = useState(false);
  useEffect(() => {
    const h = () => setIsFullscreen(Boolean(mediaRef.current && document.fullscreenElement === mediaRef.current));
    document.addEventListener('fullscreenchange', h);
    return () => document.removeEventListener('fullscreenchange', h);
  }, []);
  const toggleFullscreen = () => {
    const v = mediaRef.current;
    if (!v) return;
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else v.requestFullscreen?.().catch(() => {});
  };
  const autoPlayNext = useRef(false);
  // Teacher-led controls waiting for their file (by mediaId). receivedAt compensates the wait for play.
  const pendingRef = useRef<Map<string, { action: string; time?: number; receivedAt: number; soft?: boolean }>>(new Map());
  const loadedIdRef = useRef<string | null>(null);
  const ledRef = useRef<{ time: number; at: number } | null>(null);
  const [needsGesture, setNeedsGesture] = useState(false);
  const knownIds = useRef<Set<string>>(new Set());
  const loadedOnce = useRef(false);
  const probingRef = useRef(false);
  // What the professor last did with a teacher-led file (live or from the server state).
  const [ledState, setLedState] = useState<{ id: string; action: string } | null>(null);

  const current = items[index] || null;
  const teacherLed = current?.mode === 'synced';
  const shared = professorInCall && Boolean(current) && !teacherLed;
  // Both are listening to it right now: normal speed, and no jump to the next file.
  const inStep = shared && ledState?.id === current?.media.id && ledState?.action !== 'stop';
  const sharedRef = useRef(false);
  sharedRef.current = shared;
  const teacherLedRef = useRef(false);
  teacherLedRef.current = teacherLed;
  const currentIdRef = useRef<string | null>(null);
  currentIdRef.current = current?.media.id ?? null;
  const langRef = useRef(language);
  langRef.current = language;
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const onNewRef = useRef(onNewMaterial);
  onNewRef.current = onNewMaterial;

  const flushRef = useRef<() => void>(() => {});
  const load = useCallback(async () => {
    try {
      const list = await listMySharedMedia();
      const fresh = list.some((i) => !knownIds.current.has(i.media.id));
      // no toast for what was already there when the page opened
      if (fresh && loadedOnce.current) onNewRef.current?.();
      loadedOnce.current = true;
      knownIds.current = new Set(list.map((i) => i.media.id));
      // keep the current file selected if it is still shared
      const keep = list.filter((i) => i.media.kind !== 'DOCUMENT').findIndex((i) => i.media.id === currentIdRef.current);
      setAllItems(list);
      setIndex(keep >= 0 ? keep : 0);
    } catch { /* offline - keep the last list */ return; }
    requestState();
  }, []);

  // Ask the server what the professor is playing right now (late join / reconnect / reload).
  const requestState = () => {
    if (!socket.connected) return;
    socket.emit('media:state-request', {}, (states: Array<{ mediaId: string; action: string; time: number }> | undefined) => {
      if (!Array.isArray(states)) return;
      const now = performance.now();
      for (const st of states) {
        if (st.action !== 'play' && st.action !== 'pause') continue;
        const known = itemsRef.current.find((x) => x.media.id === st.mediaId);
        if (known && known.mode !== 'synced' && !sharedRef.current) continue;
        const cur = pendingRef.current.get(st.mediaId);
        if (cur && !cur.soft) continue; // a live control is newer
        pendingRef.current.set(st.mediaId, { action: st.action, time: st.time, receivedAt: now, soft: true });
        setLedState({ id: st.mediaId, action: st.action });
      }
      flushRef.current();
    });
  };

  useEffect(() => { void load(); }, [load]);

  // Professor shared/removed something, or we reconnected after being offline.
  useEffect(() => {
    const refresh = () => { void load(); };
    socket.on('media:shares-updated', refresh);
    socket.on('connect', refresh);
    return () => { socket.off('media:shares-updated', refresh); socket.off('connect', refresh); };
  }, [load]);

  // Refresh when the window/tab becomes active again (debounced)
  useEffect(() => {
    let timer: number | undefined;
    const onActive = () => {
      if (document.visibilityState === 'hidden') return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { void load(); }, 400);
    };
    window.addEventListener('focus', onActive);
    document.addEventListener('visibilitychange', onActive);
    return () => { window.clearTimeout(timer); window.removeEventListener('focus', onActive); document.removeEventListener('visibilitychange', onActive); };
  }, [load]);

  // Signed URL for the selected file
  const fetchUrl = useCallback(async (id: string, resume?: { time: number; play: boolean }) => {
    setLoadingUrl(true); setUrlError(null);
    try {
      const u = await getPlaybackUrl('media', id);
      if (currentIdRef.current !== id) return;
      if (resume) resumeRef.current = resume;
      loadedIdRef.current = null;
      setUrl(u);
      return true;
    } catch (e: any) {
      if (currentIdRef.current === id) { setUrl(null); setUrlError(e?.message || t(langRef.current, 'cannotPlayFile')); }
      return false;
    } finally {
      if (currentIdRef.current === id) setLoadingUrl(false);
    }
  }, []);

  useEffect(() => {
    resignedRef.current = false;
    resumeRef.current = null;
    loadedIdRef.current = null;
    setUrl(null); setUrlError(null);
    ledRef.current = null;
    setCur(0); setDur(0); setPlaying(false); setNeedsGesture(false);
    if (!current) return;
    void fetchUrl(current.media.id);
  }, [current?.media.id, fetchUrl]);

  // Playback failed (expired signed URL, network blip): re-sign once and resume, else show Retry.
  const recover = () => {
    const id = currentIdRef.current;
    if (!id) return;
    const m = mediaRef.current;
    const resume = { time: m?.currentTime || 0, play: m ? !m.paused : false };
    if (!resignedRef.current) {
      resignedRef.current = true;
      void fetchUrl(id, resume).then((ok) => { if (ok === false) setUrlError((e) => e || t(language, 'cannotPlayFile')); });
    } else {
      setUrl(null);
      setUrlError(t(language, 'cannotPlayFile'));
    }
  };
  const retry = () => {
    const id = currentIdRef.current;
    if (!id) return;
    resignedRef.current = false;
    void fetchUrl(id, resumeRef.current || undefined);
  };
  const safePlay = (m: HTMLVideoElement) => {
    m.play().catch((e: any) => {
      if (e?.name === 'NotSupportedError' || e?.name === 'NetworkError') recover();
    });
  };

  // What the student does with a self-paced file during a call reaches the professor's player too.
  const tellProfessor = (action: LedAction) => {
    const id = currentIdRef.current;
    if (!sharedRef.current || !id) return;
    socket.emit('media:student-control', { mediaId: id, action, time: mediaRef.current?.currentTime || 0 });
    if (action !== 'seek') setLedState({ id, action });
  };
  const seekTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(seekTimer.current), []);
  const seekTo = (sec: number) => {
    setCur(sec);
    if (mediaRef.current) mediaRef.current.currentTime = sec;
    window.clearTimeout(seekTimer.current); // dragging: only the place where it stops
    seekTimer.current = window.setTimeout(() => tellProfessor('seek'), 150);
  };

  // A teacher-led file starts only on the professor's command. Keyboard and headset media
  // keys would otherwise still reach the player.
  useEffect(() => {
    const ms = navigator.mediaSession;
    if (!ms || !teacherLed) return;
    const keys: MediaSessionAction[] = ['play', 'pause', 'stop', 'seekbackward', 'seekforward', 'seekto'];
    const set = (h: (() => void) | null) => keys.forEach((k) => { try { ms.setActionHandler(k, h); } catch { /* not supported */ } });
    set(() => {});
    return () => set(null);
  }, [teacherLed]);
  const onPlayEvent = () => {
    if (teacherLedRef.current && !ledRef.current && !probingRef.current) { mediaRef.current?.pause(); return; }
    setPlaying(true); setNeedsGesture(false);
  };

  // Play on a teacher-led command; the browser may refuse autoplay without a user gesture.
  const ledPlay = (m: HTMLVideoElement) => {
    m.play().then(() => setNeedsGesture(false)).catch((e: any) => {
      if (e?.name === 'NotAllowedError') setNeedsGesture(true);
      else if (e?.name === 'NotSupportedError' || e?.name === 'NetworkError') recover();
    });
  };

  const applyControl = (m: HTMLVideoElement, p: { action: string; time?: number; receivedAt: number; soft?: boolean }) => {
    const elapsed = Math.max(0, (performance.now() - p.receivedAt) / 1000);
    const hasTime = typeof p.time === 'number' && Number.isFinite(p.time);
    const target = hasTime ? (p.time as number) + (p.action === 'play' ? elapsed : 0) : undefined;
    m.playbackRate = 1;
    if (p.action === 'stop') { m.pause(); m.currentTime = 0; setCur(0); setNeedsGesture(false); ledRef.current = null; return; }
    if (target !== undefined) {
      // periodic state refreshes must not cause audible jumps when already in sync
      if (!(p.soft && Math.abs(m.currentTime - target) < (p.action === 'play' ? 1.5 : 0.5))) { m.currentTime = target; setCur(target); }
    }
    if (p.action === 'play') {
      ledRef.current = { time: target ?? m.currentTime, at: performance.now() };
      if (!(p.soft && !m.paused)) ledPlay(m);
    } else if (p.action === 'pause') { m.pause(); setNeedsGesture(false); ledRef.current = null; }
  };

  // Apply every pending teacher-led control whose file is selected and loaded; select files that are not.
  const flush = () => {
    const now = performance.now();
    for (const [mid, p] of Array.from(pendingRef.current)) {
      if (now - p.receivedAt > 60000) { pendingRef.current.delete(mid); continue; }
      const idx = items.findIndex((x) => x.media.id === mid);
      if (idx < 0) continue; // list not refreshed yet
      if (idx !== index) {
        // "play" always switches. A paused teacher-led file is selected only when the student
        // is not listening to something else (e.g. after a reload), so nobody is yanked away.
        const busy = Boolean(mediaRef.current && !mediaRef.current.paused);
        if (p.action !== 'play' && (busy || !p.soft)) { pendingRef.current.delete(mid); continue; }
        setIndex(idx); break;
      }
      const m = mediaRef.current;
      if (!m || loadedIdRef.current !== mid || m.readyState < 1) continue; // applied from onLoaded
      pendingRef.current.delete(mid);
      applyControl(m, p);
    }
  };
  flushRef.current = flush;
  useEffect(() => { flush(); }, [items, index]); // eslint-disable-line react-hooks/exhaustive-deps

  // Teacher-led playback commands from the professor
  useEffect(() => {
    const onControl = (d: { mediaId: string; action: string; time?: number }) => {
      const known = itemsRef.current.some((x) => x.media.id === d.mediaId);
      if (d.action === 'stop' && !known) { pendingRef.current.delete(d.mediaId); return; }
      // One player: a new "play" replaces any other file still waiting to play.
      if (d.action === 'play') {
        for (const [mid, p] of Array.from(pendingRef.current)) if (mid !== d.mediaId && p.action === 'play') pendingRef.current.delete(mid);
      }
      pendingRef.current.set(d.mediaId, { action: d.action, time: d.time, receivedAt: performance.now() });
      setLedState({ id: d.mediaId, action: d.action });
      // file not in our list yet: refresh it, the control is applied once it appears
      if (!known) void load();
      flushRef.current();
    };
    socket.on('media:control', onControl);
    return () => { socket.off('media:control', onControl); };
  }, [load]);

  const onLoaded = () => {
    const m = mediaRef.current;
    if (!m) return;
    const id = currentIdRef.current;
    const fallback = current?.media.durationSec;
    const proceed = () => {
      if (mediaRef.current !== m || currentIdRef.current !== id) return;
      loadedIdRef.current = id;
      setDur(safeDuration(m.duration, fallback));
      m.playbackRate = teacherLed || inStep ? 1 : rate;
      if (id && pendingRef.current.has(id)) {
        resumeRef.current = null;
        flush();
      } else if (resumeRef.current) {
        const r = resumeRef.current;
        resumeRef.current = null;
        if (r.time > 0) m.currentTime = r.time;
        if (r.play) safePlay(m);
      } else if (autoPlayNext.current) {
        autoPlayNext.current = false;
        if (!teacherLedRef.current) { safePlay(m); tellProfessor('play'); }
      }
    };
    if (Number.isFinite(m.duration) && m.duration > 0) { proceed(); return; }
    // Browser-recorded WebM reports Infinity: probe the real length first, then apply any pending control.
    setDur(safeDuration(fallback));
    probingRef.current = true;
    void ensureFiniteDuration(m).then((d) => { if (d > 0) setDur(d); }).finally(() => { probingRef.current = false; proceed(); });
  };

  // Teacher-led always plays at 1x; the student's own choice comes back in self-paced mode.
  useEffect(() => { if (mediaRef.current) mediaRef.current.playbackRate = teacherLed || inStep ? 1 : rate; }, [teacherLed, inStep, rate, url]);

  // The browser blocked autoplay: the student's click starts it at the teacher's current position.
  const startLed = () => {
    const m = mediaRef.current; if (!m) return;
    const led = ledRef.current;
    if (led) m.currentTime = led.time + (performance.now() - led.at) / 1000;
    m.playbackRate = 1;
    m.play().then(() => setNeedsGesture(false)).catch(() => {});
  };

  const onEnded = () => {
    if (teacherLed || inStep || probingRef.current) return;
    if (repeatOne) { const m = mediaRef.current; if (m) { m.currentTime = 0; safePlay(m); } return; }
    // Go on with the next self-paced file; teacher-led ones wait for the professor.
    const next = items.findIndex((x, i) => i > index && x.mode !== 'synced');
    if (continuous && next > 0) { autoPlayNext.current = true; setIndex(next); }
  };

  const toggle = () => {
    const m = mediaRef.current; if (!m) return;
    if (m.paused) { safePlay(m); tellProfessor('play'); } else { m.pause(); tellProfessor('pause'); }
  };
  const stop = () => { const m = mediaRef.current; if (!m) return; m.pause(); m.currentTime = 0; setCur(0); tellProfessor('stop'); };
  const go = (i: number) => { if (i < 0 || i >= items.length) return; autoPlayNext.current = playing && items[i].mode !== 'synced'; setIndex(i); };
  const changeRate = (r: number) => { setRate(r); if (mediaRef.current) mediaRef.current.playbackRate = r; };

  // Straight to the studio with this file as the professor's track.
  const [practising, setPractising] = useState(false);
  const [practiceError, setPracticeError] = useState<string | null>(null);
  const practise = async () => {
    if (!current) return;
    if (!getLearnerSession()) { focusLearnerGate(); return; }
    setPractising(true); setPracticeError(null);
    try {
      touchLearner();
      const s = await createMyPracticeSession(current.media.title, current.media.id);
      mediaRef.current?.pause();
      openPracticeStudio(s.id);
    } catch (e: any) { setPracticeError(e.message); }
    finally { setPractising(false); }
  };

  const isVideo = current?.media.kind === 'VIDEO';
  const ledForCurrent = teacherLed && ledState && ledState.id === current?.media.id ? ledState.action : null;
  const ledPlaying = ledForCurrent === 'play';
  // Selection is locked only while the professor is actually playing the selected teacher-led file.
  const selectionLocked = ledPlaying && playing;
  const modeTag = (led: boolean, small?: boolean) => (
    <span className={`inline-flex items-center gap-1 font-medium rounded-full border shrink-0 ${small ? 'text-[10px] px-1.5 py-px' : 'text-[11px] px-2 py-0.5'} ${led ? 'bg-amber-500/10 text-amber-300 border-amber-500/30' : 'bg-white/5 text-slate-300 border-white/10'}`}>
      {led && <Radio className={small ? 'w-2.5 h-2.5' : 'w-3 h-3'} aria-hidden />}{led ? t(language, 'teacherLed') : t(language, 'selfPaced')}
    </span>
  );

  return (
    <div className="glass-panel p-5 space-y-4">
      <div className="flex items-center gap-2">
        <Library className="w-5 h-5 text-slate-400" aria-hidden />
        <h3 className="text-base font-semibold text-white">{t(language, 'labMaterials')}</h3>
        {allItems.length > 0 && <span className="count-chip">{allItems.length}</span>}
      </div>

      {allItems.length === 0 && <p className="text-sm text-slate-500 py-6 text-center">{t(language, 'noMaterials')}</p>}

      {items.length > 0 && current && (
        <>
          {/* Player card */}
          <div className="rounded-xl bg-black/30 border border-white/10 p-3.5 space-y-3">
            <div className="flex items-center gap-3 min-w-0">
              <FileKindIcon kind={current.media.kind} mimeType={current.media.mimeType} name={current.media.originalName || current.media.title} variant="tile" size="lg" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-white truncate">{current.media.title}</div>
                <div className="flex items-center gap-2 mt-1">
                  {modeTag(teacherLed)}
                  <span className="text-[11px] text-slate-500">{FILE_TYPE_LABEL[fileTypeOf(current.media.kind, current.media.mimeType, current.media.originalName || current.media.title)]}</span>
                </div>
              </div>
            </div>

            {loadingUrl && <div className="flex items-center gap-2 text-xs text-slate-400"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> {t(language, 'student.loadingFile')}</div>}
            {urlError && !loadingUrl && (
              <div className="flex items-center gap-2 text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg p-2">
                <TriangleAlert className="w-4 h-4 shrink-0" aria-hidden /><span className="flex-1">{urlError}</span>
                <button onClick={retry} className="btn-outline btn-sm"><RefreshCw className="w-3.5 h-3.5" aria-hidden />{t(language, 'retry')}</button>
              </div>
            )}
            {url && (
              <div className={isVideo ? 'relative group' : 'contents'}>
              <video
                key={url}
                ref={mediaRef}
                src={url}
                playsInline
                preload="metadata"
                controls={isFullscreen && !teacherLed}
                controlsList="nodownload noremoteplayback"
                onDoubleClick={isVideo ? toggleFullscreen : undefined}
                className={isVideo ? `w-full rounded-lg bg-black ${isFullscreen ? '' : 'max-h-64'}` : 'hidden'}
                onLoadedMetadata={onLoaded}
                onPlay={onPlayEvent}
                onPause={() => setPlaying(false)}
                onTimeUpdate={(e) => setCur((e.target as HTMLVideoElement).currentTime)}
                onEnded={onEnded}
                onError={recover}
              />
              {isVideo && (
                <button onClick={toggleFullscreen} className="absolute top-2 end-2 btn-icon btn-sm bg-black/60 opacity-80 hover:opacity-100 focus:opacity-100"
                  title={t(language, 'core.fullscreen')} aria-label={t(language, 'core.fullscreen')}>
                  <Maximize2 className="w-3.5 h-3.5" aria-hidden />
                </button>
              )}
              </div>
            )}
            {teacherLed && needsGesture && url && (
              <div className="flex items-center gap-2 text-xs text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2" role="status">
                <Radio className="w-4 h-4 shrink-0" aria-hidden /><span className="flex-1">{t(language, 'media.tapToListen')}</span>
                <button onClick={startLed} className="btn-primary btn-sm"><Play className="w-3.5 h-3.5" aria-hidden />{t(language, 'play')}</button>
              </div>
            )}

            {url && <SoundWave key={url} language={language} src={url} media={mediaRef} durationSec={current.media.durationSec} onSeek={teacherLed ? undefined : seekTo} whenPlayed />}

            <div className="flex items-center gap-2">
              <span className="text-[11px] font-mono text-slate-400 w-11 text-end">{formatDuration(cur)}</span>
              <input type="range" min={0} max={dur || 0} step={0.1} value={Math.min(cur, dur || 0)} disabled={teacherLed || !dur}
                onChange={(e) => seekTo(Number(e.target.value))}
                className="flex-1 accent-emerald-500" aria-label={t(language, 'student.seek')} />
              <span className="text-[11px] font-mono text-slate-400 w-11">{formatDuration(dur)}</span>
            </div>

            {teacherLed ? (
              <div className="rounded-lg bg-amber-500/10 border border-amber-500/25 px-3 py-2.5 space-y-1" role="status">
                {!ledPlaying && (
                  <div className="flex items-start gap-2 text-xs text-amber-100">
                    <Radio className="w-4 h-4 shrink-0 text-amber-300 mt-px" aria-hidden /><span>{t(language, 'student.ledNotice')}</span>
                  </div>
                )}
                {ledForCurrent && ledForCurrent !== 'stop' && (
                  <div className={`flex items-center gap-1.5 text-[11px] font-medium text-amber-300 ${ledPlaying ? '' : 'ps-6'}`}>
                    {ledPlaying ? <Play className="w-3 h-3" aria-hidden /> : <Pause className="w-3 h-3" aria-hidden />}
                    {ledPlaying ? t(language, 'student.ledPlaying') : t(language, 'student.ledPaused')}
                  </div>
                )}
              </div>
            ) : (<>
              {shared && <p className="text-[11px] text-emerald-300 text-center" role="status">{t(language, 'media.bothControl')}</p>}
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button onClick={() => go(index - 1)} disabled={index === 0} className="btn-icon" aria-label={t(language, 'previous')} title={t(language, 'previous')}><SkipBack className="w-4 h-4 rtl:-scale-x-100" /></button>
                <button onClick={toggle} disabled={!url} className="btn-primary" title={playing ? t(language, 'pause') : t(language, 'play')}>
                  {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}<span>{playing ? t(language, 'pause') : t(language, 'play')}</span>
                </button>
                <button onClick={stop} disabled={!url} className="btn-icon" aria-label={t(language, 'stop')} title={t(language, 'stop')}><Square className="w-4 h-4" /></button>
                <button onClick={() => go(index + 1)} disabled={index >= items.length - 1} className="btn-icon" aria-label={t(language, 'next')} title={t(language, 'next')}><SkipForward className="w-4 h-4 rtl:-scale-x-100" /></button>
                <span className="w-px h-6 bg-white/10 mx-1" />
                <button onClick={() => setRepeatOne((v) => !v)} className={`btn-icon ${repeatOne ? '!bg-emerald-500/20 !border-emerald-500/50 !text-emerald-300' : ''}`} title={`${t(language, 'repeatOne')}: ${repeatOne ? t(language, 'student.on') : t(language, 'student.off')}`} aria-label={t(language, 'repeatOne')} aria-pressed={repeatOne}><Repeat1 className="w-4 h-4" /></button>
                <button onClick={() => setContinuous((v) => !v)} className={`btn-icon ${continuous ? '!bg-emerald-500/20 !border-emerald-500/50 !text-emerald-300' : ''}`} title={`${t(language, 'continuous')}: ${continuous ? t(language, 'student.on') : t(language, 'student.off')}`} aria-label={t(language, 'continuous')} aria-pressed={continuous}><ListVideo className="w-4 h-4" /></button>
                <select value={inStep ? 1 : rate} disabled={inStep} onChange={(e) => changeRate(Number(e.target.value))} title={t(language, 'speed')}
                  className="input w-auto font-mono" aria-label={t(language, 'speed')}>
                  {SPEEDS.map((s) => <option key={s} value={s} className="bg-slate-900">{s}×</option>)}
                </select>
              </div>
              <button onClick={() => void practise()} disabled={practising} className="btn-outline w-full" title={t(language, 'wave.practiseTip')}>
                {practising ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <AudioWaveform className="w-4 h-4 text-emerald-400" aria-hidden />}<span>{t(language, 'wave.practise')}</span>
              </button>
              {practiceError && <p className="text-xs text-red-300" role="alert">{practiceError}</p>}
            </>)}
          </div>

          {/* Playlist */}
          {selectionLocked && (
            <p className="text-[11px] text-amber-300 flex items-center gap-1.5" role="status"><Lock className="w-3 h-3 shrink-0" aria-hidden />{t(language, 'student.ledLocked')}</p>
          )}
          <ol className="space-y-1 max-h-60 overflow-y-auto pe-1">
            {items.map((it, i) => {
              const led = it.mode === 'synced';
              const selected = i === index;
              const d = it.media.durationSec;
              return (
                <li key={it.shareId}>
                  <button onClick={() => { if (!selected) go(i); }} disabled={selectionLocked && !selected}
                    title={selectionLocked && !selected ? t(language, 'student.ledLocked') : undefined}
                    aria-current={selected ? 'true' : undefined}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg border text-start transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${selected ? 'bg-emerald-500/10 border-emerald-500/50' : 'bg-white/[0.03] border-white/10 hover:border-white/25'}`}>
                    <FileKindIcon kind={it.media.kind} mimeType={it.media.mimeType} name={it.media.originalName || it.media.title} variant="tile" size="sm" />
                    <span className={`text-sm truncate flex-1 ${selected ? 'text-white font-medium' : 'text-slate-200'}`}>{it.media.title}</span>
                    {led && modeTag(true, true)}
                    {d > 0 && <span className="text-[11px] font-mono text-slate-400 shrink-0">{formatDuration(d)}</span>}
                    {selected && playing && <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" aria-hidden />}
                  </button>
                </li>
              );
            })}
          </ol>
        </>
      )}

      <SharedDocuments language={language} items={docs} />
    </div>
  );
};
