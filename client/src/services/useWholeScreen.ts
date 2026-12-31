import { useCallback, useEffect, useRef, useState } from 'react';

const REST_MS = 3000;

/**
 * Lets a view fill the whole screen, over the browser and the taskbar. The page itself goes
 * full screen, not one element, so an incoming call or a message still shows over the view;
 * the view fills the page with its own classes. It ends with Esc, with `toggle`, and by
 * itself when it is no longer `possible`. Where the browser refuses, the view fills the window.
 */
export function useWholeScreen(possible: boolean) {
  const [wanted, setWanted] = useState(false);
  const full = wanted && possible;
  const fullRef = useRef(full);
  useEffect(() => { fullRef.current = full; }, [full]);
  useEffect(() => { if (!possible) setWanted(false); }, [possible]);

  const toggle = useCallback(() => {
    if (fullRef.current) { setWanted(false); return; }
    setWanted(true);
    const page = document.documentElement;
    if (document.fullscreenElement || !page.requestFullscreen) return;
    page.requestFullscreen({ navigationUI: 'hide' })
      .then(() => { if (!fullRef.current) void document.exitFullscreen().catch(() => {}); }) // the call ended meanwhile
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!full) return;
    const changed = () => { if (!document.fullscreenElement) setWanted(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.fullscreenElement) setWanted(false); };
    document.addEventListener('fullscreenchange', changed);
    window.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('fullscreenchange', changed);
      window.removeEventListener('keydown', key);
      if (document.fullscreenElement === document.documentElement) document.exitFullscreen().catch(() => {});
    };
  }, [full]);

  return { full, toggle };
}

/**
 * True when nothing has moved for three seconds, so the bars over a full-screen picture can go away.
 * They stay while the mouse is on a `[data-bar]`, or one of its menus is open.
 */
export function useResting(on: boolean, box: React.RefObject<HTMLElement | null>): boolean {
  const [resting, setResting] = useState(false);
  useEffect(() => {
    if (!on) return;
    let timer = 0, x = -1, y = -1;
    const rest = () => {
      if (box.current?.querySelector('[data-bar]:hover, [data-bar] [aria-expanded="true"], [data-bar] :focus-visible')) timer = window.setTimeout(rest, 1000);
      else setResting(true);
    };
    const wake = () => { setResting(false); clearTimeout(timer); timer = window.setTimeout(rest, REST_MS); };
    // The browser also reports a "move" when only the page under a still mouse has changed.
    const moved = (e: PointerEvent) => { if (e.clientX !== x || e.clientY !== y) { x = e.clientX; y = e.clientY; wake(); } };
    wake();
    window.addEventListener('pointermove', moved);
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    return () => {
      clearTimeout(timer); setResting(false);
      window.removeEventListener('pointermove', moved);
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
    };
  }, [on, box]);
  return on && resting;
}

/**
 * How a camera picture is laid on a full screen: up to the edges, unless that would cut away
 * more than about a quarter of it (a phone held upright, a very wide screen).
 */
export function useFills(on: boolean, video: React.RefObject<HTMLVideoElement | null>): boolean {
  const [fills, setFills] = useState(false);
  useEffect(() => {
    const v = video.current;
    if (!on || !v) return;
    const measure = () => {
      const r = (v.videoWidth / v.videoHeight) / (window.innerWidth / window.innerHeight);
      setFills(r > 0.72 && r < 1.39);
    };
    measure();
    v.addEventListener('resize', measure);
    v.addEventListener('loadedmetadata', measure);
    window.addEventListener('resize', measure);
    return () => {
      v.removeEventListener('resize', measure);
      v.removeEventListener('loadedmetadata', measure);
      window.removeEventListener('resize', measure);
    };
  }, [on, video]);
  return on && fills;
}
