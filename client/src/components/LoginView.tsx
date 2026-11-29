import React, { useState, useEffect } from 'react';
import { User, Language } from '../types';
import { login, SERVER_URL } from '../services/api';
import { KeyRound, User as UserIcon, ArrowRight, Sparkles, Languages, Download, MonitorDown } from 'lucide-react';
import { APP_VERSION } from '../constants/version';
import { BrandMark } from './common/BrandMark';
import { ThemeToggle } from './common/ThemeToggle';
import { t, tf } from '../i18n';

interface LoginViewProps {
  onLoginSuccess: (user: User, token: string) => void;
  language: Language;
  onSelectLanguage: (lang: Language) => void;
}

export const LoginView: React.FC<LoginViewProps> = ({ onLoginSuccess, language, onSelectLanguage }) => {
  const isArabic = language === 'ar';
  const isUrdu = language === 'ur';

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [consent, setConsent] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [appVersion, setAppVersion] = useState<string>(APP_VERSION);
  const [isElectron, setIsElectron] = useState(false);

  useEffect(() => {
    const electronDetected = Boolean(
      (window as any).electronAPI?.isElectron ||
      (typeof navigator !== 'undefined' && navigator.userAgent.toLowerCase().includes('electron'))
    );
    setIsElectron(electronDetected);

    const electronAPI = (window as any).electronAPI;
    if (electronAPI?.getAppVersion) {
      electronAPI.getAppVersion().then((v: string) => {
        if (v) setAppVersion(v);
      }).catch(() => {});
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const data = await login(username, password, consent);
      localStorage.setItem('arabic_lab_token', data.token);
      onLoginSuccess(data.user, data.token);
    } catch (err: any) {
      setError(err.message || t(language, 'core.loginFailed'));
    } finally {
      setLoading(false);
    }
  };

  const handleQuickSelect = (u: string, p: string) => {
    setUsername(u);
    setPassword(p);
  };

  const presets: { label: string; u: string; p: string }[] = [
    { label: t(language, 'core.roleProfessor'), u: 'professor', p: 'Prof@Lab2026' },
    ...['01', '02', '03', '04'].map((n) => ({ label: tf(language, 'core.cabinN', { n }), u: `cabin${n}`, p: 'Student@Lab2026' })),
    { label: t(language, 'core.roleAdmin'), u: 'admin', p: 'Admin@Lab2026' },
  ];

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 py-10" dir={isArabic || isUrdu ? 'rtl' : 'ltr'}>
      <div className="w-full max-w-[420px]">
        {/* Top bar */}
        <div className="flex items-center justify-between mb-6">
          <span className="text-xs text-slate-500" title={`${t(language, 'core.appName')} v${appVersion} (${t(language, isElectron ? 'core.desktopApp' : 'core.web')})`}>
            v{appVersion} · {t(language, isElectron ? 'core.desktopApp' : 'core.web')}
            <span className="ms-2 ps-2 border-s border-white/15 font-medium">{t(language, 'core.developedBy')}</span>
          </span>
          <div className="flex items-center gap-1">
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
        </div>

        <div className="glass-panel-elevated p-7">
          {/* Brand */}
          <div className="mb-6">
            <BrandMark size={44} className="mb-4" />
            <h1 className="text-xl font-semibold text-white">
              {t(language, 'core.signInTitle')}
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              {t(language, 'core.institution')}
            </p>
          </div>

          {error && (
            <div className="mb-4 px-3 py-2.5 rounded-lg bg-red-500/10 ring-1 ring-red-500/40 text-sm text-red-200" role="alert">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="login-username" className="field-label">
                {t(language, 'core.username')}
              </label>
              <div className="relative">
                <UserIcon className="w-4 h-4 text-slate-500 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden />
                <input id="login-username" type="text" value={username} onChange={(e) => setUsername(e.target.value)}
                  required autoComplete="username" autoFocus className="input !ps-9"
                  placeholder={t(language, 'core.usernamePlaceholder')} />
              </div>
            </div>

            <div>
              <label htmlFor="login-password" className="field-label">
                {t(language, 'core.password')}
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-500 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden />
                <input id="login-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                  required autoComplete="current-password" className="input !ps-9" placeholder="••••••••" />
              </div>
            </div>

            <label className="flex items-start gap-2.5 cursor-pointer text-xs text-slate-400 leading-relaxed">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)}
                className="mt-0.5 w-4 h-4 shrink-0 accent-emerald-500 cursor-pointer" />
              <span>
                {t(language, 'core.consent')}
              </span>
            </label>

            <button type="submit" disabled={loading || !consent} className="btn-primary btn-lg w-full">
              <span>
                {t(language, loading ? 'core.signingIn' : 'core.signIn')}
              </span>
              {!loading && <ArrowRight className="w-4 h-4 rtl:-scale-x-100" aria-hidden />}
            </button>
          </form>

          {/* Quick fill */}
          <div className="mt-6 pt-5 border-t border-white/10">
            <div className="flex items-center gap-1.5 text-xs text-slate-500 mb-2.5">
              <Sparkles className="w-3.5 h-3.5" aria-hidden />
              <span>{t(language, 'core.quickFill')}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {presets.map((pr) => (
                <button key={pr.u} type="button" onClick={() => handleQuickSelect(pr.u, pr.p)}
                  aria-pressed={username === pr.u}
                  className={`btn-outline btn-sm ${username === pr.u ? '!border-emerald-400/60 !bg-emerald-500/10 !text-emerald-200' : ''}`}>
                  {pr.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Lab setup downloads */}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs">
          <a href={`${SERVER_URL}/api/download/electron-installer`} download="ArabicLab-Setup.exe"
            className="inline-flex items-center gap-1.5 text-slate-400 hover:text-slate-200 transition-colors"
            title={t(language, 'core.downloadWinAppTip')}>
            <Download className="w-3.5 h-3.5" aria-hidden />
            {t(language, 'core.downloadWinApp')}
          </a>
          <span className="text-slate-700" aria-hidden>·</span>
          <a href={`${SERVER_URL}/api/download/cabin-setup?clientUrl=${encodeURIComponent(typeof window !== 'undefined' ? window.location.origin : '')}`}
            download="Setup-ArabicLab-Cabin.bat"
            className="inline-flex items-center gap-1.5 text-slate-400 hover:text-slate-200 transition-colors"
            title={t(language, 'core.studentPcSetupTip')}>
            <MonitorDown className="w-3.5 h-3.5" aria-hidden />
            {t(language, 'core.studentPcSetup')}
          </a>
        </div>
      </div>
    </div>
  );
};
