import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Language } from '../types';
import { t } from '../i18n';
import film from '../assets/splash/start.mp4';
import still from '../assets/splash/start.webp';
import './Splash.css';

// The start screen: the Kaaba at night, then the Prophet's Mosque at dawn, with the name of the app.
// It lies over the app, which loads and works underneath. The moving picture is drawn by code, see
// presentation/src/splash; `node presentation/tools/render-splash.mjs` makes it again.

const KEY = 'arabic_lab_started';
/** Seconds of the film: the opening words, the app's name, and when it opens into the app. */
const WORDS = [0.7, 3.2] as const, NAME = 4.7, LEAVE = 7.1;
const FADE = 800;

/** Once each time the app is started, not again when the page reloads itself. */
const starting = (() => { try { return !sessionStorage.getItem(KEY); } catch { return false; } })();
const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const language = (): Language => { try { const v = localStorage.getItem('arabic_lab_lang'); return v === 'ar' || v === 'ur' ? v : 'en'; } catch { return 'en'; } };

export const Splash: React.FC = () => {
  const [state, setState] = useState<'open' | 'leaving' | 'gone'>(starting ? 'open' : 'gone');
  // The film, or one quiet picture where it cannot play or movement is not wanted.
  const [quiet, setQuiet] = useState(calm);
  const [part, setPart] = useState<'' | 'words' | 'name'>('');
  const video = useRef<HTMLVideoElement>(null), bar = useRef<HTMLDivElement>(null);
  const [lang] = useState(language);
  const leave = useCallback(() => setState((s) => (s === 'open' ? 'leaving' : s)), []);

  useEffect(() => {
    if (!starting) return;
    try { sessionStorage.setItem(KEY, '1'); } catch { /* private window */ }
  }, []);

  // It never holds anybody up: whatever happens to the film, it is over after eleven seconds.
  useEffect(() => {
    if (state !== 'open') return;
    const end = setTimeout(leave, 11000);
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || /^F\d+$/.test(e.key)) return;
      // These would press a button of the page below. Letters go on to the sign-in box.
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); }
      leave();
    };
    window.addEventListener('keydown', key, true);
    return () => { clearTimeout(end); window.removeEventListener('keydown', key, true); };
  }, [state, leave]);

  useEffect(() => {
    if (state !== 'leaving') return;
    document.documentElement.classList.remove('starting');
    const end = setTimeout(() => setState('gone'), FADE);
    return () => clearTimeout(end);
  }, [state]);

  // The words follow the film itself, also on a slow computer.
  useEffect(() => {
    const v = video.current;
    if (state !== 'open' || quiet || !v) return;
    let frame = 0;
    const slow = setTimeout(() => { if (v.currentTime === 0) setQuiet(true); }, 3500);
    const follow = () => {
      const s = v.currentTime;
      setPart(s >= NAME ? 'name' : s >= WORDS[0] && s < WORDS[1] ? 'words' : '');
      if (bar.current) bar.current.style.transform = `scaleX(${Math.min(1, s / LEAVE)})`;
      if (s >= LEAVE || v.ended) leave(); else frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);
    v.muted = true;
    v.play().catch((e: unknown) => { if (!(e instanceof DOMException && e.name === 'AbortError')) setQuiet(true); });
    return () => { clearTimeout(slow); cancelAnimationFrame(frame); };
  }, [state, quiet, leave]);

  useEffect(() => {
    if (state !== 'open' || !quiet) return;
    const show = setTimeout(() => setPart('name'), 150), end = setTimeout(leave, 3200);
    return () => { clearTimeout(show); clearTimeout(end); };
  }, [state, quiet, leave]);

  if (state === 'gone') return null;
  return (
    <div className={`splash${state === 'leaving' ? ' splash-leave' : ''}`} dir={lang === 'en' ? 'ltr' : 'rtl'} onClick={leave}>
      {quiet
        ? <img className="splash-picture" src={still} alt={t(lang, 'core.splashScene')} />
        : <video ref={video} className="splash-picture" src={film} muted playsInline preload="auto" disablePictureInPicture aria-label={t(lang, 'core.splashScene')} onError={() => setQuiet(true)} />}
      <div className="splash-shade" />
      <p className={`splash-text splash-words${part === 'words' ? ' splash-on' : ''}`} lang="ar" dir="rtl">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</p>
      <div className={`splash-text splash-name${part === 'name' ? ' splash-on' : ''}`}>
        <p className="splash-title" lang="ar" dir="rtl">{t('ar', 'core.appName')}</p>
        <div className="splash-rule"><span /></div>
        <p className="splash-sub" lang={lang === 'ur' ? 'ur' : 'en'} dir={lang === 'ur' ? 'rtl' : 'ltr'}>{t(lang === 'ur' ? 'ur' : 'en', 'core.appName')}</p>
      </div>
      <button type="button" className="splash-skip" tabIndex={-1}>{t(lang, 'core.splashSkip')}</button>
      <div className="splash-bar"><div ref={bar} /></div>
    </div>
  );
};
