import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Pause, Play, Square } from 'lucide-react';
import { Language, MediaShare } from '../../types';
import { t } from '../../i18n';
import { getPlaybackUrl } from '../../services/api';
import { ensureFiniteDuration, safeDuration } from '../../services/mediaDuration';
import { emitLed, LedAction, LedState, PeerControl } from '../../services/teacherLed';
import { SoundWave } from '../common/SoundWave';

// Teacher-led preview: the media element is the single source of truth. Every real play / pause /
// seek / end on it (native controls or our buttons) is relayed to the students exactly once.
export const TeacherLedPlayer: React.FC<{
  language: Language; share: MediaShare; initial?: LedState; onAction?: (a: LedAction) => void;
  onPlayingChange?: (playing: boolean) => void; videoClass?: string;
  /** Start playing for the students as soon as the file is ready. */
  autoPlay?: boolean;
  /** What the student just did with the same file (both control it during a call). */
  peer?: PeerControl | null;
}> = ({ language, share, initial, onAction, onPlayingChange, videoClass = 'max-h-72', autoPlay = false, peer }) => {
  const elRef = useRef<HTMLMediaElement | null>(null);
  const quietUntil = useRef(0); // our own changes to the element are not relayed
  const quiet = (ms: number) => { quietUntil.current = Math.max(quietUntil.current, performance.now() + ms); };
  const probeRef = useRef(false); // duration probe seeks the element: never relay that
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const initialRef = useRef(initial);
  const autoPlayRef = useRef(autoPlay);
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;
  const onPlayingRef = useRef(onPlayingChange);
  onPlayingRef.current = onPlayingChange;
  useEffect(() => { onPlayingRef.current?.(playing); }, [playing]);
  useEffect(() => () => onPlayingRef.current?.(false), []);
  const isVideo = share.media.kind === 'VIDEO';

  useEffect(() => {
    let alive = true;
    getPlaybackUrl('media', share.mediaId)
      .then((u) => { if (alive) setUrl(u); })
      .catch((e) => { if (alive) setError(e?.message || t(language, 'cannotPlayFile')); });
    return () => { alive = false; };
  }, [share.mediaId, language]);

  useEffect(() => {
    const el = elRef.current;
    if (!el || !url) return;
    let alive = true;
    const send = (a: LedAction) => { if (alive && performance.now() > quietUntil.current && !probeRef.current) { emitLed(share, a, a === 'stop' ? 0 : el.currentTime || 0); onActionRef.current?.(a); } };
    const onPlay = () => { setPlaying(true); send('play'); };
    const onPause = () => { setPlaying(false); if (!el.ended) send('pause'); };
    const onSeeked = () => send('seek');
    const onEnded = () => { setPlaying(false); send('stop'); };
    const applyInitial = () => {
      // panel opened while students are already listening: join their position
      const st = initialRef.current;
      initialRef.current = undefined;
      const start = autoPlayRef.current && st?.action !== 'play';
      autoPlayRef.current = false;
      if (start) {
        // Begin (or go on where it was paused) and tell the students once, when it really plays.
        quiet(800);
        if (st) el.currentTime = st.time;
        el.play().then(() => { if (alive) { emitLed(share, 'play', el.currentTime); onActionRef.current?.('play'); } }).catch(() => {});
        return;
      }
      if (!st) return;
      quiet(800);
      const t0 = st.action === 'play' ? st.time + (performance.now() - st.at) / 1000 : st.time;
      if (Number.isFinite(t0)) el.currentTime = Math.min(t0, safeDuration(el.duration) || t0);
      if (st.action === 'play') el.play().catch(() => {});
    };
    const onMeta = () => {
      if (probeRef.current) return;
      probeRef.current = true;
      void ensureFiniteDuration(el).then(() => {
        // the restore-seek fires 'seeked' shortly after resolving; keep ignoring it briefly
        window.setTimeout(() => { probeRef.current = false; }, 600);
        if (alive) applyInitial();
      });
    };
    el.addEventListener('play', onPlay);
    el.addEventListener('pause', onPause);
    el.addEventListener('seeked', onSeeked);
    el.addEventListener('ended', onEnded);
    el.addEventListener('loadedmetadata', onMeta);
    if (el.readyState >= 1) onMeta();
    return () => {
      alive = false;
      el.removeEventListener('play', onPlay);
      el.removeEventListener('pause', onPause);
      el.removeEventListener('seeked', onSeeked);
      el.removeEventListener('ended', onEnded);
      el.removeEventListener('loadedmetadata', onMeta);
    };
  }, [url, share]);

  // The student's play / pause / seek / stop, repeated here without sending it back.
  useEffect(() => {
    if (!peer) return;
    const el = elRef.current;
    const time = peer.time + (peer.action === 'play' ? (performance.now() - peer.at) / 1000 : 0);
    if (!el || el.readyState < 1 || probeRef.current) { // still loading: join there when ready
      autoPlayRef.current = false;
      const action = peer.action === 'seek' ? initialRef.current?.action ?? 'pause' : peer.action;
      initialRef.current = action === 'stop' ? undefined : { mediaId: share.mediaId, action, time: peer.time, at: peer.at };
      return;
    }
    quiet(350);
    if (peer.action === 'stop') { el.pause(); el.currentTime = 0; return; }
    el.currentTime = time;
    if (peer.action === 'play') el.play().catch(() => {});
    else if (peer.action === 'pause') el.pause();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peer]);

  const toggle = () => {
    const el = elRef.current;
    if (!el) return;
    if (el.paused) el.play().catch(() => {});
    else el.pause();
  };
  const stop = () => {
    const el = elRef.current;
    if (el) {
      quiet(400);
      el.pause();
      el.currentTime = 0;
    }
    emitLed(share, 'stop', 0);
    onAction?.('stop');
    setPlaying(false);
  };

  if (error) return <div className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2" role="alert">{error}</div>;
  return (
    <div className="space-y-2">
      {!url
        ? <div className="flex items-center gap-2 text-xs text-slate-400 p-2" role="status"><Loader2 className="w-4 h-4 animate-spin" aria-hidden />{t(language, 'psLoadingAudio')}</div>
        : isVideo
          ? <video ref={elRef as React.Ref<HTMLVideoElement>} src={url} controls playsInline className={`led-player w-full rounded-lg bg-black ${videoClass}`} />
          : <audio ref={elRef as React.Ref<HTMLAudioElement>} src={url} controls className="led-player w-full" />}
      {url && <SoundWave key={url} language={language} src={url} media={elRef} durationSec={share.media.durationSec} onSeek={(s) => { if (elRef.current) elRef.current.currentTime = s; }} />}
      <div className="flex flex-wrap gap-2">
        <button onClick={toggle} disabled={!url} className="btn-primary btn-sm min-w-24">
          {playing ? <Pause className="w-3.5 h-3.5" aria-hidden /> : <Play className="w-3.5 h-3.5" aria-hidden />}{t(language, playing ? 'pause' : 'play')}
        </button>
        <button onClick={stop} disabled={!url} className="btn-outline btn-sm"><Square className="w-3.5 h-3.5 text-slate-400" aria-hidden />{t(language, 'stop')}</button>
      </div>
    </div>
  );
};
