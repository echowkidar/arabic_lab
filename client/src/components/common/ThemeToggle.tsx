import React from 'react';
import { Sun, Moon } from 'lucide-react';
import type { Language } from '../../types';
import { t } from '../../i18n';
import { useTheme } from '../../services/theme';

/** Light / dark switch for the top bar. Shows the theme you will switch TO. */
export const ThemeToggle: React.FC<{ language: Language; showLabel?: boolean }> = ({ language, showLabel = false }) => {
  const [theme, setTheme] = useTheme();
  const next = theme === 'dark' ? 'light' : 'dark';
  const label = t(language, next === 'light' ? 'core.themeLight' : 'core.themeDark');
  return (
    <button type="button" onClick={() => setTheme(next)} className={showLabel ? 'btn-ghost' : 'btn-ghost !px-2.5'}
      title={label} aria-label={label}>
      {next === 'light' ? <Sun className="w-4 h-4" aria-hidden /> : <Moon className="w-4 h-4" aria-hidden />}
      {showLabel && <span className="hidden xl:inline">{t(language, next === 'light' ? 'core.themeLightShort' : 'core.themeDarkShort')}</span>}
    </button>
  );
};
