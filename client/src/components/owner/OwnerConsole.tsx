import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, Languages, LogOut, RefreshCw } from 'lucide-react';
import type { Language, User } from '../../types';
import { isRtl, t } from '../../i18n';
import { fetchOwnerOverview, type OwnerOverview } from '../../services/licenseApi';
import { licenseErrorText } from '../../services/licenseText';
import { BrandMark } from '../common/BrandMark';
import { ThemeToggle } from '../common/ThemeToggle';
import { Notice } from '../common/Notice';
import { LabsTab } from './LabsTab';
import { KeysTab } from './KeysTab';
import { IssueKeyDialog } from './IssueKeyDialog';
import { OwnPasswordDialog } from './OwnPasswordDialog';

interface OwnerConsoleProps {
  user: User;
  language: Language;
  onSelectLanguage: (l: Language) => void;
  onLogout: () => void;
}

export const OwnerConsole: React.FC<OwnerConsoleProps> = ({ user, language, onSelectLanguage, onLogout }) => {
  const [data, setData] = useState<OwnerOverview | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'labs' | 'keys'>('labs');
  /** null: closed; labId '': any lab */
  const [issue, setIssue] = useState<{ labId: string } | null>(null);
  const [changingPassword, setChangingPassword] = useState(false);

  const fetchData = useCallback(() => {
    fetchOwnerOverview()
      .then((d) => { setData(d); setError(null); })
      .catch(setError)
      .finally(() => setLoading(false));
  }, []);
  useEffect(fetchData, [fetchData]);
  const reload = () => { setLoading(true); fetchData(); };

  const tiles = data && [
    ['license.tileLabs', data.labs.length],
    ['license.tileCabins', data.labs.reduce((n, l) => n + l.cabinLimit, 0)],
    ['license.onlineNow', data.labs.reduce((n, l) => n + l.onlineCabins, 0)],
    ['license.tileUnused', data.licenses.filter((l) => l.status === 'UNUSED').length],
  ] as const;

  return (
    <div className="min-h-screen" dir={isRtl(language) ? 'rtl' : 'ltr'}>
      <header className="border-b border-white/10">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <BrandMark size={36} />
            <div className="min-w-0">
              <h1 className="text-base font-semibold text-white">{t(language, 'license.ownerConsole')}</h1>
              <p className="text-xs text-slate-400 truncate">{user.name}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <label className="relative flex items-center" title={t(language, 'core.language')}>
              <Languages className="w-4 h-4 text-slate-400 absolute start-2.5 pointer-events-none" aria-hidden />
              <select value={language} onChange={(e) => onSelectLanguage(e.target.value as Language)} aria-label={t(language, 'core.language')}
                className="appearance-none h-9 ps-8 pe-3 rounded-lg bg-transparent text-[13px] font-medium text-slate-200 hover:bg-white/5 cursor-pointer focus:outline-none">
                <option value="en">English</option>
                <option value="ar">العربية</option>
                <option value="ur">اردو</option>
              </select>
            </label>
            <ThemeToggle language={language} />
            <button type="button" onClick={() => setChangingPassword(true)} className="btn-ghost"
              title={t(language, 'staff.changeMine')} aria-label={t(language, 'staff.changeMine')}>
              <KeyRound className="w-4 h-4" aria-hidden="true" /><span className="hidden md:inline">{t(language, 'staff.changeMine')}</span>
            </button>
            <button type="button" onClick={onLogout} className="btn-ghost" title={t(language, 'license.signOut')} aria-label={t(language, 'license.signOut')}>
              <LogOut className="w-4 h-4 rtl:-scale-x-100" aria-hidden="true" /><span className="hidden sm:inline">{t(language, 'license.signOut')}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-5 space-y-5">
        {error !== null && (
          <Notice>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{licenseErrorText(language, error)}</span>
              <button type="button" onClick={reload} className="btn-outline btn-sm">{t(language, 'license.retry')}</button>
            </div>
          </Notice>
        )}
        {!data || !tiles ? (
          loading && <p className="py-16 text-center text-sm text-slate-400" role="status">{t(language, 'license.loading')}</p>
        ) : (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {tiles.map(([label, value]) => (
                <div key={label} className="glass-panel p-4">
                  <p className="text-2xl font-bold text-white tabular-nums">{value}</p>
                  <p className="text-xs text-slate-400">{t(language, label)}</p>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="segmented" role="tablist">
                {(['labs', 'keys'] as const).map((id) => (
                  <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
                    {t(language, id === 'labs' ? 'license.tabLabs' : 'license.tabKeys')}
                  </button>
                ))}
              </div>
              <button type="button" onClick={reload} className="btn-icon" title={t(language, 'staff.refresh')} aria-label={t(language, 'staff.refresh')}>
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              </button>
            </div>
            {tab === 'labs'
              ? <LabsTab labs={data.labs} language={language} onChanged={reload} onIssueKey={(labId) => setIssue({ labId })} />
              : <KeysTab licenses={data.licenses} language={language} onChanged={reload} onIssueKey={() => setIssue({ labId: '' })} />}
          </>
        )}
      </main>

      {issue && data && (
        <IssueKeyDialog overview={data} labId={issue.labId} language={language} onClose={() => setIssue(null)} onSaved={reload} />
      )}
      {changingPassword && <OwnPasswordDialog language={language} onClose={() => setChangingPassword(false)} />}
    </div>
  );
};
