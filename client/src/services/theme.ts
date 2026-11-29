import { useEffect, useState } from 'react';

export type Theme = 'light' | 'dark';

const KEY = 'arabic_lab_theme';
const listeners = new Set<(t: Theme) => void>();

/** Saved choice; the lab's original dark look is the default. */
export function getTheme(): Theme {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'light' || v === 'dark') return v;
  } catch { /* storage blocked */ }
  return 'dark';
}

/** Apply a theme to the page (and remember nothing). */
export function applyTheme(t: Theme, animate = false) {
  const root = document.documentElement;
  if (animate) {
    root.classList.add('theme-switching');
    window.setTimeout(() => root.classList.remove('theme-switching'), 260);
  }
  root.dataset.theme = t;
  root.style.colorScheme = t;
  listeners.forEach((fn) => fn(t));
}

/** Change and remember the theme. */
export function setTheme(t: Theme) {
  try { localStorage.setItem(KEY, t); } catch { /* storage blocked */ }
  applyTheme(t, true);
}

export function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setLocal] = useState<Theme>(() => (document.documentElement.dataset.theme as Theme) || getTheme());
  useEffect(() => {
    listeners.add(setLocal);
    return () => { listeners.delete(setLocal); };
  }, []);
  return [theme, setTheme];
}
