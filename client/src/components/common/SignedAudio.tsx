import React, { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { getPlaybackUrl } from '../../services/api';
import { Language } from '../../types';
import { t } from '../../i18n';
import { ensureFiniteDuration } from '../../services/mediaDuration';
import { SoundWave } from './SoundWave';

interface SignedAudioProps {
  type: 'student' | 'media';
  id: string;
  autoPlay?: boolean;
  video?: boolean;
  className?: string;
  mediaRef?: React.Ref<HTMLMediaElement>;
  language?: Language;
}

// Fetches a short-lived signed URL (permission-checked on the server) and
// plays it with native controls - used for previews and grading.
export const SignedAudio: React.FC<SignedAudioProps> = ({ type, id, autoPlay, video, className, mediaRef, language }) => {
  // Falls back to the page language (set by App) when no prop is passed.
  const docLang = typeof document !== 'undefined' ? document.documentElement.lang : 'en';
  const lang: Language = language || (docLang === 'ar' || docLang === 'ur' ? docLang : 'en');
  const elRef = useRef<HTMLMediaElement | null>(null);
  const setEl = (el: HTMLMediaElement | null) => {
    elRef.current = el;
    if (typeof mediaRef === 'function') mediaRef(el);
    else if (mediaRef) mediaRef.current = el;
  };
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setUrl(null);
    setError(null);
    getPlaybackUrl(type, id)
      .then((u) => { if (alive) setUrl(u); })
      .catch((e) => { if (alive) setError(e.message || t(lang, 'cannotPlayFile')); });
    return () => { alive = false; };
  }, [type, id, lang]);

  if (error) return <div className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2" role="alert">{error}</div>;
  if (!url) return <div className="flex items-center gap-2 text-xs text-slate-400 p-2" role="status"><Loader2 className="w-4 h-4 animate-spin" aria-hidden />{t(lang, 'psLoadingAudio')}</div>;
  // Browser-recorded WebM has no length in its header: measure it so the native seek bar works.
  const onMeta = (e: React.SyntheticEvent<HTMLMediaElement>) => { void ensureFiniteDuration(e.currentTarget); };
  if (video) return <video ref={setEl} src={url} controls autoPlay={autoPlay} onLoadedMetadata={onMeta} className={className || 'w-full max-h-72 rounded-lg bg-black'} />;
  return (
    <div className="w-full space-y-2">
      <SoundWave key={url} language={lang} src={url} media={elRef} tone={type === 'student' ? 'student' : 'teacher'} onSeek={(s) => { if (elRef.current) elRef.current.currentTime = s; }} />
      <audio ref={setEl} src={url} controls autoPlay={autoPlay} onLoadedMetadata={onMeta} className={className || 'w-full'} />
    </div>
  );
};
