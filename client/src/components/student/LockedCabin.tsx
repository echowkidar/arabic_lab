import React from 'react';
import { Languages, Lock, LogOut } from 'lucide-react';
import { Language, User } from '../../types';
import { t, tf } from '../../i18n';
import { BrandMark } from '../common/BrandMark';
import { ThemeToggle } from '../common/ThemeToggle';
import { ConnectionBadge } from '../common/ConnectionBadge';

interface LockedCabinProps {
  user: User;
  language: Language;
  onSelectLanguage: (l: Language) => void;
  onLogout: () => void;
}

/** A cabin PC that no licence key covers yet. It stays signed in and waits: no microphone, no camera.
 *  Sign out is always offered here, in case somebody signed in to the wrong cabin. */
export const LockedCabin: React.FC<LockedCabinProps> = ({ user, language, onSelectLanguage, onLogout }) => (
  <div className={`min-h-screen flex flex-col items-center justify-center p-4 py-10 ${language === 'en' ? 'font-sans' : 'font-arabic'}`} dir={language === 'en' ? 'ltr' : 'rtl'}>
    <div className="w-full max-w-[440px]">
      <div className="flex items-center justify-end gap-1 mb-4">
        <ThemeToggle language={language} />
        <label className="relative flex items-center">
          <Languages className="w-4 h-4 text-slate-400 absolute start-2.5 pointer-events-none" aria-hidden />
          <select value={language} onChange={(e) => onSelectLanguage(e.target.value as Language)} aria-label={t(language, 'core.language')}
            className="appearance-none h-8 ps-8 pe-3 rounded-lg bg-transparent text-[13px] font-medium text-slate-300 hover:bg-white/5 cursor-pointer focus:outline-none">
            <option value="en">English</option>
            <option value="ar">العربية</option>
            <option value="ur">اردو</option>
          </select>
        </label>
      </div>

      <main className="glass-panel-elevated p-7 flex flex-col items-center text-center gap-3">
        <BrandMark size={44} />
        {user.lab?.name && <p className="text-sm text-slate-400 break-words max-w-full">{user.lab.name}</p>}
        {user.cabinNumber != null && <p className="text-3xl font-bold text-white tabular-nums">{tf(language, 'core.cabinN', { n: String(user.cabinNumber).padStart(2, '0') })}</p>}
        <span className="media-empty-icon is-muted"><Lock className="w-6 h-6" aria-hidden /></span>
        <h1 className="text-lg font-semibold text-slate-100">{t(language, 'core.lockedTitle')}</h1>
        <p className="text-sm text-slate-400">{t(language, 'core.lockedHint')}</p>
        <ConnectionBadge language={language} />
        <button onClick={onLogout} className="btn-outline mt-2">
          <LogOut className="w-4 h-4 rtl:-scale-x-100" aria-hidden /><span>{t(language, 'core.signOut')}</span>
        </button>
      </main>
    </div>
  </div>
);
