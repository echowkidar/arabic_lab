import React, { useState } from 'react';
import { KeyRound, Search } from 'lucide-react';
import type { Language } from '../../types';
import { t } from '../../i18n';
import type { LicenseStatus, OwnerLicense } from '../../services/licenseApi';
import { statusBadge } from '../../services/licenseText';
import { formatDateTime } from '../../services/recorder';
import { CopyButton } from '../common/CopyButton';
import { KeyDetailsDialog } from './KeyDetailsDialog';

const filters = ['ALL', 'UNUSED', 'ACTIVE', 'BLOCKED'] as const;
const loose = (v: string) => v.toLowerCase().replace(/[\s-]/g, '');

export const KeysTab: React.FC<{
  licenses: OwnerLicense[];
  language: Language;
  onChanged: () => void;
  onIssueKey: () => void;
}> = ({ licenses, language, onChanged, onIssueKey }) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'ALL' | LicenseStatus>('ALL');
  const [openId, setOpenId] = useState<number | null>(null);

  const q = loose(query);
  const visible = licenses.filter((l) => (filter === 'ALL' || l.status === filter)
    && (!q || [l.number, l.key, l.lab?.name, l.lab?.code, l.note].some((v) => v && loose(v).includes(q))));
  const open = licenses.find((l) => l.id === openId); // from the latest overview, so it updates after a change

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-500 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden />
          <input value={query} onChange={(e) => setQuery(e.target.value)} className="input w-full !ps-9"
            placeholder={t(language, 'license.search')} aria-label={t(language, 'license.search')} />
        </div>
        <div className="segmented flex-wrap">
          {filters.map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {t(language, f === 'ALL' ? 'license.all' : statusBadge[f].label)}
            </button>
          ))}
        </div>
        <button type="button" onClick={onIssueKey} className="btn-primary">
          <KeyRound className="w-4 h-4" aria-hidden="true" />{t(language, 'license.issueKey')}
        </button>
      </div>

      {visible.length === 0 ? (
        <p className="glass-panel p-8 text-center text-sm text-slate-400">{t(language, 'license.noMatch')}</p>
      ) : (
        <div className="glass-panel overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-white/10 text-slate-400 text-xs">
                {(['license.number', 'license.key', 'license.cabins', 'license.lab', 'license.status', 'license.issuedOn', 'license.activatedOn'] as const)
                  .map((k) => <th key={k} className="py-3 px-3 font-medium text-start whitespace-nowrap">{t(language, k)}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {visible.map((l) => (
                <tr key={l.id} onClick={() => setOpenId(l.id)} className="hover:bg-white/[0.03] cursor-pointer">
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <button type="button" dir="ltr" className="font-medium text-emerald-300 hover:underline cursor-pointer"
                      onClick={(e) => { e.stopPropagation(); setOpenId(l.id); }}>{l.number}</button>
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <span className="flex items-center gap-2">
                      <span dir="ltr" className="font-mono text-slate-300">{l.key}</span>
                      <CopyButton text={l.key} language={language} label={t(language, 'license.copyKey')} iconOnly />
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-slate-100">{l.cabins}</td>
                  <td className="py-2.5 px-3 text-slate-100">{l.lab?.name || <span className="text-slate-500">{t(language, 'license.anyLab')}</span>}</td>
                  <td className="py-2.5 px-3"><span className={`status-badge ${statusBadge[l.status].className}`}>{t(language, statusBadge[l.status].label)}</span></td>
                  <td className="py-2.5 px-3 text-slate-400 whitespace-nowrap">{formatDateTime(l.issuedAt).date}</td>
                  <td className="py-2.5 px-3 text-slate-400 whitespace-nowrap">{formatDateTime(l.activatedAt).date}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <KeyDetailsDialog license={open} language={language} onClose={() => setOpenId(null)} onChanged={onChanged} />}
    </div>
  );
};
