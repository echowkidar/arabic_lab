import React, { useCallback, useEffect, useState } from 'react';
import { BadgeCheck, Printer } from 'lucide-react';
import type { Language } from '../../types';
import { t, tf } from '../../i18n';
import { activateKey, checkKey, fetchLabLicense, type KeyPreview, type LabLicense } from '../../services/licenseApi';
import { licenseErrorText, statusBadge } from '../../services/licenseText';
import { isCompleteKey } from '../../services/licenseKey';
import { socket } from '../../services/socket';
import { formatDateTime } from '../../services/recorder';
import { Dialog } from '../common/Dialog';
import { Notice } from '../common/Notice';
import { Field } from '../common/Field';
import { CopyButton } from '../common/CopyButton';
import { LicenseKeyInput } from '../common/LicenseKeyInput';
import { LicensePrint } from './LicensePrint';

const LicenseCard: React.FC<{ data: LabLicense; online: number; language: Language }> = ({ data, online, language }) => {
  const names = data.cabinUsernames;
  const active = data.status === 'ACTIVE';
  return (
    <section className="glass-panel p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-white flex items-center gap-2">
            <BadgeCheck className={`w-5 h-5 shrink-0 ${active ? 'text-emerald-400' : 'text-slate-500'}`} aria-hidden="true" />
            <span className="break-words">{data.lab.name}</span>
          </h3>
          {data.lab.department && <p className="text-sm text-slate-400 mt-0.5">{data.lab.department}</p>}
        </div>
        <span className={`status-badge ${active ? 'status-online' : 'status-offline'}`}>
          <span className="pulse-dot" />{t(language, active ? 'license.active' : 'license.inactive')}
        </span>
      </div>
      <p className="mt-4 text-white">
        <span className="text-4xl font-bold tabular-nums">{data.cabinLimit}</span>{' '}
        <span className="text-sm text-slate-400">{t(language, 'license.cabinsWord')}</span>
      </p>
      <dl className="mt-4 pt-4 border-t border-white/10 grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
        <div>
          <dt className="text-xs text-slate-400">{t(language, 'license.validity')}</dt>
          <dd className="text-slate-100 font-medium">{data.licenses.length ? t(language, 'license.lifetime') : '—'}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-400">{t(language, 'license.onlineNow')}</dt>
          <dd className="text-slate-100 font-medium">{online}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-400">{t(language, 'license.signInNames')}</dt>
          <dd className="text-slate-100 font-medium font-mono">
            {names.length ? <span dir="ltr">{names[0]} – {names[names.length - 1]}</span> : '—'}
          </dd>
        </div>
      </dl>
    </section>
  );
};

const KeyTable: React.FC<{ data: LabLicense; language: Language }> = ({ data, language }) => (
  <section>
    <h3 className="text-sm font-semibold text-slate-100 mb-2">{t(language, 'license.yourKeys')}</h3>
    {data.licenses.length === 0 ? (
      <p className="glass-panel p-4 text-sm text-slate-400 text-center">{t(language, 'license.noKeys')}</p>
    ) : (
      <div className="overflow-x-auto">
        <table className="w-full text-start text-sm">
          <thead>
            <tr className="border-b border-white/10 text-slate-400 text-xs">
              {(['license.number', 'license.key', 'license.cabins', 'license.status', 'license.issuedOn', 'license.activatedOn', 'license.activatedBy'] as const)
                .map((k) => <th key={k} className="pb-2 px-3 font-medium text-start whitespace-nowrap">{t(language, k)}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {data.licenses.map((l) => (
              <tr key={l.number} className="align-top">
                <td className="py-2.5 px-3 text-slate-100 whitespace-nowrap"><span dir="ltr">{l.number}</span></td>
                <td className="py-2.5 px-3 text-slate-300 font-mono whitespace-nowrap"><span dir="ltr">{l.keyMasked}</span></td>
                <td className="py-2.5 px-3 text-slate-100">{l.cabins}</td>
                <td className="py-2.5 px-3">
                  <span className={`status-badge ${statusBadge[l.status].className}`}>{t(language, statusBadge[l.status].label)}</span>
                  {l.blockReason && <p className="text-xs text-slate-400 mt-1 min-w-[140px]">{t(language, 'license.reason')}: {l.blockReason}</p>}
                </td>
                <td className="py-2.5 px-3 text-slate-400 whitespace-nowrap">{formatDateTime(l.issuedAt).date}</td>
                <td className="py-2.5 px-3 text-slate-400 whitespace-nowrap">{formatDateTime(l.activatedAt).date}</td>
                <td className="py-2.5 px-3 text-slate-300">{l.activatedBy || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </section>
);

const ActivateForm: React.FC<{
  language: Language;
  first: boolean;
  onActivated: (data: LabLicense, createdAccounts: string[]) => void;
}> = ({ language, first, onActivated }) => {
  const [key, setKey] = useState('');
  const [preview, setPreview] = useState<KeyPreview | null>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (!preview) {
        setPreview(await checkKey(key));
      } else {
        const res = await activateKey(key, preview.newAccounts > 0 ? password : undefined);
        setKey(''); setPreview(null); setPassword('');
        onActivated(res.license, res.createdAccounts);
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="glass-panel p-4 sm:p-5 space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-slate-100">{t(language, 'license.enterTitle')}</h3>
        <p className="text-xs text-slate-400 mt-1">{t(language, first ? 'license.firstKey' : 'license.addHint')}</p>
      </div>
      {/* a changed key has to be checked again */}
      <LicenseKeyInput value={key} language={language} autoFocus={first}
        onChange={(v) => { if (v !== key) { setKey(v); setPreview(null); setError(null); } }} />
      {preview && (
        <Notice tone="success">
          {tf(language, 'license.preview', { cabins: preview.cabins, now: preview.currentLimit, after: preview.newLimit })}
        </Notice>
      )}
      {preview && preview.newAccounts > 0 && (
        <Field label={t(language, 'license.cabinPassword')} hint={t(language, 'license.cabinPasswordHint')} language={language}
          type="password" value={password} onChange={setPassword} required minLength={6} autoComplete="new-password" autoFocus />
      )}
      {error !== null && <Notice>{licenseErrorText(language, error)}</Notice>}
      <div className="flex justify-end">
        <button type="submit" disabled={busy || !isCompleteKey(key)} className="btn-primary">
          {t(language, preview ? 'license.activate' : 'license.checkKey')}
        </button>
      </div>
    </form>
  );
};

interface LicenseModalProps {
  /** Active cabins, and how many of them are online now: both can change while the window is open. */
  cabinLimit: number;
  online: number;
  language: Language;
  onClose: () => void;
  onActivated: () => void;
}

export const LicenseModal: React.FC<LicenseModalProps> = ({ cabinLimit, online, language, onClose, onActivated }) => {
  const [data, setData] = useState<LabLicense | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [done, setDone] = useState<{ total: number; accounts: string[] } | null>(null);
  // The form keeps its place while the dialog is open, even once the first key is active.
  const [first, setFirst] = useState<boolean | null>(null);

  const load = useCallback(() => {
    fetchLabLicense()
      .then((d) => { setData(d); setFirst((f) => f ?? d.status === 'INACTIVE'); setLoadError(null); })
      .catch(setLoadError);
  }, []);
  useEffect(load, [load, cabinLimit]);
  // The owner changed a key while this window is open; the number of cabins may be the same.
  useEffect(() => {
    socket.on('license:changed', load);
    return () => { socket.off('license:changed', load); };
  }, [load]);

  const activated = (next: LabLicense, accounts: string[]) => {
    setData(next);
    setDone({ total: next.cabinLimit, accounts });
    onActivated();
  };

  const form = <ActivateForm language={language} first={first === true} onActivated={activated} />;

  return (
    <Dialog title={t(language, 'license.title')} subtitle={t(language, 'license.subtitle')} language={language} onClose={onClose} wide>
      {!data ? (
        loadError !== null ? (
          <div className="space-y-3">
            <Notice>{licenseErrorText(language, loadError)}</Notice>
            <button type="button" onClick={load} className="btn-outline">{t(language, 'license.retry')}</button>
          </div>
        ) : <p className="py-10 text-center text-sm text-slate-400" role="status">{t(language, 'license.loading')}</p>
      ) : (
        <div className="space-y-5">
          {done && (
            <Notice tone="success">
              <p className="font-semibold">{tf(language, 'license.activated', { n: done.total })}</p>
              {done.accounts.length > 0 && (
                <div className="mt-2">
                  <p className="text-xs mb-1">{t(language, 'license.createdAccounts')}</p>
                  <p dir="ltr" className="font-mono text-xs max-h-24 overflow-y-auto break-words mb-2">{done.accounts.join(', ')}</p>
                  <CopyButton text={done.accounts.join('\n')} language={language} />
                </div>
              )}
            </Notice>
          )}
          {first && form}
          <LicenseCard data={data} online={online} language={language} />
          <KeyTable data={data} language={language} />
          {!first && form}
          <div className="flex justify-end">
            <button type="button" onClick={() => window.print()} className="btn-outline">
              <Printer className="w-4 h-4" aria-hidden="true" />{t(language, 'license.print')}
            </button>
          </div>
          <LicensePrint data={data} language={language} />
        </div>
      )}
    </Dialog>
  );
};
