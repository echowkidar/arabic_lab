import React, { useEffect, useRef, useState } from 'react';
import { LayoutGrid, Check, RotateCcw } from 'lucide-react';
import type { Language } from '../types';
import { t, tf } from '../i18n';

export type GridCols = 'auto' | 2 | 3 | 4 | 5 | 6;
export interface GridPrefs { cols: GridCols; cabins: number[] | null } // null = all cabins

const KEY = 'arabic_lab_grid_v1';
const numbers = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

export function loadGridPrefs(): GridPrefs {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    const cols: GridCols = [2, 3, 4, 5, 6].includes(v?.cols) ? v.cols : 'auto';
    const cabins = Array.isArray(v?.cabins) ? v.cabins.map(Number).filter((n: number) => Number.isInteger(n) && n >= 1) : null;
    return { cols, cabins: cabins && cabins.length ? cabins : null };
  } catch {
    return { cols: 'auto', cabins: null };
  }
}

export function saveGridPrefs(p: GridPrefs) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage blocked */ }
}

/** Columns that actually fit the window (a narrow screen never gets 6 tiny cards). */
export function useEffectiveCols(cols: GridCols): number | null {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const on = () => setWidth(window.innerWidth);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  if (cols === 'auto') return null;
  const cap = width < 640 ? 1 : width < 900 ? 2 : width < 1200 ? 3 : width < 1500 ? 4 : 6;
  return Math.min(cols, cap);
}

/** All, the active cabins (1..limit), then tens: 1–10, 11–20 … up to the last cabin. */
function presets(language: Language, count: number, limit: number): { label: string; range: number[] | null }[] {
  return [
    { label: t(language, 'core.gridAll'), range: null },
    ...(limit > 0 ? [{ label: t(language, 'core.gridActive'), range: numbers(1, limit) }] : []),
    ...numbers(1, Math.ceil(count / 10)).map((i) => {
      const from = i * 10 - 9, to = Math.min(i * 10, count);
      return { label: `${from}–${to}`, range: numbers(from, to) };
    }),
  ];
}

interface GridViewMenuProps {
  prefs: GridPrefs;
  onChange: (p: GridPrefs) => void;
  language: Language;
  /** Cabins on the professor's screen, and how many of them (from 1) are active. */
  count: number;
  limit: number;
}

export const GridViewMenu: React.FC<GridViewMenuProps> = ({ prefs, onChange, language, count, limit }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  const all = numbers(1, count);
  const shown = prefs.cabins ? all.filter((n) => prefs.cabins!.includes(n)) : all;
  const customised = prefs.cols !== 'auto' || prefs.cabins !== null;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const setCabins = (list: number[] | null) => {
    const clean = list && list.length && list.length < count ? [...new Set(list)].sort((a, b) => a - b) : null;
    onChange({ ...prefs, cabins: clean });
  };
  const toggle = (n: number) => {
    const next = shown.includes(n) ? shown.filter((x) => x !== n) : [...shown, n];
    if (next.length === 0) return; // always keep at least one cabin
    setCabins(next);
  };
  const samePreset = (range: number[] | null) =>
    range === null ? prefs.cabins === null : prefs.cabins !== null && prefs.cabins.length === range.length && range.every((n) => prefs.cabins!.includes(n));

  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-haspopup="dialog"
        className={`btn-outline ${customised ? '!border-emerald-400/50' : ''}`} title={t(language, 'core.gridTitle')}>
        <LayoutGrid className="w-4 h-4 text-slate-400" aria-hidden />
        <span>{t(language, 'core.gridView')}</span>
        {prefs.cabins && <span className="count-chip is-alert">{shown.length}</span>}
      </button>

      {open && (
        <div role="dialog" aria-label={t(language, 'core.gridTitle')}
          className="absolute end-0 top-full mt-2 z-40 w-[340px] glass-panel-elevated p-4 space-y-4">
          <div>
            <div className="text-sm font-semibold text-slate-100">{t(language, 'core.gridTitle')}</div>
            <p className="text-xs text-slate-400 mt-0.5">{t(language, 'core.gridHint')}</p>
          </div>

          <div>
            <div className="field-label">{t(language, 'core.gridCardsPerRow')}</div>
            <div className="segmented w-full justify-between" role="group">
              {(['auto', 2, 3, 4, 5, 6] as GridCols[]).map((c) => (
                <button key={String(c)} type="button" aria-pressed={prefs.cols === c} className="flex-1 justify-center"
                  onClick={() => onChange({ ...prefs, cols: c })}>
                  {c === 'auto' ? t(language, 'core.gridAuto') : c}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-500 mt-1.5">{t(language, 'core.gridColsHint')}</p>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="field-label !mb-0">{t(language, 'core.gridShowCabins')}</span>
              <span className="text-[11px] text-slate-500">{tf(language, 'core.gridShowing', { n: shown.length, total: count })}</span>
            </div>
            <div className="flex flex-wrap gap-1.5 mb-2.5">
              {presets(language, count, limit).map((p) => (
                <button key={p.label} type="button" onClick={() => setCabins(p.range)}
                  className={`btn-outline btn-sm ${samePreset(p.range) ? '!border-emerald-400/60 !bg-emerald-500/10 !text-emerald-300' : ''}`}>
                  <bdi>{p.label}</bdi>
                </button>
              ))}
            </div>
            <div className="grid grid-cols-5 gap-1.5 max-h-48 overflow-y-auto p-px">
              {all.map((n) => {
                const on = shown.includes(n);
                return (
                  <button key={n} type="button" onClick={() => toggle(n)} aria-pressed={on}
                    title={tf(language, 'core.cabinN', { n: String(n).padStart(2, '0') })}
                    className={`h-8 rounded-md text-xs font-semibold tabular-nums flex items-center justify-center gap-1 ring-1 transition-colors ${
                      on ? 'bg-emerald-500/15 ring-emerald-400/50 text-emerald-300' : 'ring-white/10 text-slate-500 hover:text-slate-200 hover:bg-white/[0.04]'}`}>
                    {on && <Check className="w-3 h-3" aria-hidden />}{String(n).padStart(2, '0')}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-white/10">
            <button type="button" onClick={() => onChange({ cols: 'auto', cabins: null })} disabled={!customised} className="btn-ghost btn-sm">
              <RotateCcw className="w-3.5 h-3.5" aria-hidden />{t(language, 'core.gridReset')}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="btn-primary btn-sm">{t(language, 'core.gridDone')}</button>
          </div>
        </div>
      )}
    </div>
  );
};
