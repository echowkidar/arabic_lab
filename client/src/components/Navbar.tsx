import React, { useState, useEffect } from 'react';
import { User, Language } from '../types';
import { RadioTower, Clapperboard, Users, LogOut, Languages, Monitor, Library, Inbox, CircleHelp, BadgeCheck } from 'lucide-react';
import { helpUi, pick } from '../help/content';
import { APP_VERSION } from '../constants/version';
import { BrandMark } from './common/BrandMark';
import { ThemeToggle } from './common/ThemeToggle';
import { MicSettings } from './common/MicSettings';
import { t, tf } from '../i18n';
import { labLine } from '../services/labLine';

interface NavbarProps {
  user: User;
  onLogout: () => void;
  onOpenBroadcast?: () => void;
  onOpenMedia?: () => void;
  onOpenSubmissions?: () => void;
  pendingSubmissions?: number;
  onOpenRecordings: () => void;
  onOpenAdmin?: () => void;
  onOpenLicense?: () => void;
  onOpenHelp?: () => void;
  recordingsCount: number;
  language: Language;
  onSelectLanguage: (lang: Language) => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  user, onLogout, onOpenBroadcast, onOpenMedia, onOpenSubmissions, pendingSubmissions = 0, onOpenRecordings, onOpenAdmin, onOpenLicense, onOpenHelp,
  recordingsCount, language, onSelectLanguage,
}) => {
  const [appVersion, setAppVersion] = useState<string>(APP_VERSION);
  const [isElectron, setIsElectron] = useState(false);

  useEffect(() => {
    const detected = Boolean((window as any).electronAPI?.isElectron || navigator.userAgent.toLowerCase().includes('electron'));
    setIsElectron(detected);
    const api = (window as any).electronAPI;
    if (api?.getAppVersion) api.getAppVersion().then((v: string) => v && setAppVersion(v)).catch(() => {});
  }, []);

  const roleLabel = t(language, user.role === 'PROFESSOR' ? 'core.roleProfessor' : user.role === 'ADMIN' ? 'core.roleAdmin' : 'core.roleStudent');
  const initials = (user.name || '?').replace(/^(Prof\.|Dr\.)\s*/i, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

  return (
    <header className="glass-panel mb-5 px-4 md:px-5 py-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 relative z-20">
      {/* Brand */}
      <div className="flex items-center gap-3 min-w-0">
        <BrandMark size={40} />
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-[15px] font-semibold text-white truncate">
              {t(language, 'core.appName')}
            </h1>
            <span title={`${t(language, 'core.appName')} v${appVersion} (${t(language, isElectron ? 'core.desktopApp' : 'core.web')})`}
              className="hidden sm:inline-flex items-center gap-1 text-[11px] font-medium px-1.5 py-0.5 rounded-md bg-white/5 text-slate-400 ring-1 ring-white/10">
              <Monitor className="w-3 h-3" aria-hidden />v{appVersion}
            </span>
          </div>
          <p className="text-xs text-slate-400 truncate">
            {labLine(language, user.lab)}
          </p>
          <p className="text-[10px] leading-tight text-slate-400 opacity-60 truncate">
            {t(language, 'core.developedBy')}
          </p>
        </div>
      </div>

      {/* Actions */}
      <nav className="flex items-center flex-wrap gap-2" aria-label={t(language, 'core.navMain')}>
        {user.role === 'PROFESSOR' && onOpenBroadcast && (
          <button onClick={onOpenBroadcast} className="btn-gold" title={t(language, 'core.broadcastTip')}>
            <RadioTower className="w-4 h-4" aria-hidden /><span>{t(language, 'core.broadcastToClass')}</span>
          </button>
        )}

        {user.role !== 'STUDENT' && onOpenSubmissions && (
          <button onClick={onOpenSubmissions} className="btn-outline" title={t(language, 'core.submissionsTip')}>
            <Inbox className="w-4 h-4 text-slate-400" aria-hidden /><span>{t(language, 'submissions')}</span>
            {pendingSubmissions > 0 && <span className="count-chip is-alert">{pendingSubmissions}</span>}
          </button>
        )}

        {user.role !== 'STUDENT' && onOpenMedia && (
          <button onClick={onOpenMedia} className="btn-outline" title={t(language, 'core.mediaTip')}>
            <Library className="w-4 h-4 text-slate-400" aria-hidden /><span>{t(language, 'mediaLibrary')}</span>
          </button>
        )}

        {(user.role === 'PROFESSOR' || user.role === 'ADMIN') && (
          <button onClick={onOpenRecordings} className="btn-outline" title={t(language, 'core.recordingsTip')}>
            <Clapperboard className="w-4 h-4 text-slate-400" aria-hidden /><span>{t(language, 'core.recordings')}</span>
            {recordingsCount > 0 && <span className="count-chip">{recordingsCount}</span>}
          </button>
        )}

        {(user.role === 'PROFESSOR' || user.role === 'ADMIN') && onOpenAdmin && (
          <button onClick={onOpenAdmin} className="btn-outline" title={t(language, 'core.usersTip')}>
            <Users className="w-4 h-4 text-slate-400" aria-hidden /><span>{t(language, 'core.users')}</span>
          </button>
        )}

        {onOpenLicense && (
          <button onClick={onOpenLicense} className="btn-ghost" title={t(language, 'core.licenceTip')} aria-label={t(language, 'core.licence')}>
            <BadgeCheck className="w-4 h-4" aria-hidden /><span className="hidden xl:inline">{t(language, 'core.licence')}</span>
          </button>
        )}

        <div className="w-px h-6 bg-white/10 mx-1 hidden md:block" />

        {onOpenHelp && (
          <button onClick={onOpenHelp} className="btn-ghost" title={pick(helpUi.title, language)} aria-label={pick(helpUi.title, language)}>
            <CircleHelp className="w-4 h-4" aria-hidden /><span className="hidden xl:inline">{pick(helpUi.open, language)}</span>
          </button>
        )}

        <MicSettings language={language} labelClassName={user.role === 'STUDENT' ? '' : 'hidden xl:inline'} />

        <ThemeToggle language={language} />

        <label className="relative flex items-center" title={t(language, 'core.language')}>
          <Languages className="w-4 h-4 text-slate-400 absolute start-2.5 pointer-events-none" aria-hidden />
          <select value={language} onChange={(e) => onSelectLanguage(e.target.value as Language)} aria-label={t(language, 'core.language')}
            className="appearance-none h-9 ps-8 pe-3 rounded-lg bg-transparent text-[13px] font-medium text-slate-200 hover:bg-white/5 cursor-pointer focus:outline-none">
            <option value="en">English</option>
            <option value="ar">العربية</option>
            <option value="ur">اردو</option>
          </select>
        </label>

        <div className="flex items-center gap-2.5 ps-2">
          <div className="w-8 h-8 rounded-full bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/30 flex items-center justify-center text-xs font-semibold shrink-0" aria-hidden>{initials}</div>
          <div className="leading-tight hidden lg:block">
            <div className="text-[13px] font-medium text-slate-100 max-w-[180px] truncate">{user.name}</div>
            <div className="text-[11px] text-slate-400">{roleLabel}{user.cabinNumber ? ` · ${tf(language, 'core.cabinN', { n: String(user.cabinNumber).padStart(2, '0') })}` : ''}</div>
          </div>
          {(user.role !== 'STUDENT' || user.allowLogout) && (
          <button onClick={onLogout} className="btn-ghost btn-sm hover:!text-red-300" title={t(language, 'core.signOut')} aria-label={t(language, 'core.signOut')}>
            <LogOut className="w-4 h-4 rtl:-scale-x-100" aria-hidden /><span className="hidden sm:inline">{t(language, 'core.signOut')}</span>
          </button>
          )}
        </div>
      </nav>
    </header>
  );
};
