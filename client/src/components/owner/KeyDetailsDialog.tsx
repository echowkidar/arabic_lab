import React, { useState } from 'react';
import type { Language } from '../../types';
import { t, tf } from '../../i18n';
import { setKeyBlocked, setKeyHidden, type OwnerLicense } from '../../services/licenseApi';
import { licenseErrorText, statusBadge } from '../../services/licenseText';
import { formatDateTime } from '../../services/recorder';
import { useEscape } from '../../services/useEscape';
import { Dialog } from '../common/Dialog';
import { Field } from '../common/Field';
import { Notice } from '../common/Notice';
import { CopyButton } from '../common/CopyButton';
import { ConfirmDialog } from '../common/ConfirmDialog';

const when = (iso: string | null) => {
  const d = formatDateTime(iso);
  return `${d.date} ${d.time}`.trim();
};

const ConfirmBlock: React.FC<{ number: string; language: Language; onConfirm: () => void; onCancel: () => void }> = ({ number, language, onConfirm, onCancel }) => {
  useEscape(onCancel);
  return (
    <ConfirmDialog message={tf(language, 'license.blockConfirm', { number })} confirmLabel={t(language, 'license.block')}
      danger language={language} onConfirm={onConfirm} onCancel={onCancel} />
  );
};

export const KeyDetailsDialog: React.FC<{
  license: OwnerLicense;
  language: Language;
  onClose: () => void;
  onChanged: () => void;
}> = ({ license: l, language, onClose, onChanged }) => {
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const change = async (save: () => Promise<unknown>) => {
    setConfirming(false); setBusy(true); setError(null);
    try {
      await save();
      setReason('');
      onChanged();
    } catch (e) { setError(e); }
    setBusy(false);
  };

  const fields: [string, React.ReactNode][] = [
    [t(language, 'license.cabins'), l.cabins],
    [t(language, 'license.lab'), l.lab ? `${l.lab.name} (${l.lab.code})` : t(language, 'license.anyLab')],
    [t(language, 'license.validity'), t(language, 'license.lifetime')],
    [t(language, 'license.note'), l.note || '—'],
    [t(language, 'license.issuedOn'), when(l.issuedAt)],
    [t(language, 'license.issuedBy'), l.issuedBy],
    [t(language, 'license.activatedOn'), when(l.activatedAt)],
    [t(language, 'license.activatedBy'), l.activatedBy || '—'],
    ...(l.status === 'BLOCKED' ? [
      [t(language, 'license.evBLOCKED'), when(l.blockedAt)],
      [t(language, 'license.reason'), l.blockReason || '—'],
    ] as [string, React.ReactNode][] : []),
  ];

  return (
    <Dialog title={`${t(language, 'license.details')} ${l.number}`} language={language} onClose={onClose}>
      <div className="space-y-4">
        <div className="glass-panel p-3 flex flex-wrap items-center justify-between gap-2">
          <span dir="ltr" className="font-mono text-sm text-white break-all select-all">{l.key}</span>
          <span className="flex items-center gap-2">
            <span className={`status-badge ${statusBadge[l.status].className}`}>{t(language, statusBadge[l.status].label)}</span>
            <CopyButton text={l.key} language={language} label={t(language, 'license.copyKey')} iconOnly />
          </span>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {fields.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-slate-400">{label}</dt>
              <dd className="text-sm text-slate-100 break-words">{value}</dd>
            </div>
          ))}
        </dl>

        <div>
          <h3 className="text-sm font-semibold text-slate-100 mb-1">{t(language, 'license.history')}</h3>
          <ul className="divide-y divide-white/5">
            {l.events.map((ev, i) => (
              <li key={i} className="py-2 text-sm flex flex-wrap justify-between gap-x-3">
                <span className="text-slate-200">
                  {t(language, `license.ev${ev.action}`)} · {ev.actor}
                  {ev.detail && <span className="text-slate-400"> · {ev.detail}</span>}
                </span>
                <span className="text-xs text-slate-500">{when(ev.at)}</span>
              </li>
            ))}
          </ul>
        </div>

        {error !== null && <Notice>{licenseErrorText(language, error)}</Notice>}

        {l.status === 'BLOCKED' ? (
          <div className="border-t border-white/10 pt-3 flex flex-wrap justify-end gap-2">
            {l.activatedAt && (
              <>
                <p className="text-xs text-slate-400 leading-relaxed w-full">{t(language, l.hidden ? 'license.hiddenNow' : 'license.hideHint')}</p>
                <button type="button" disabled={busy} onClick={() => change(() => setKeyHidden(l.id, !l.hidden))} className="btn-outline">
                  {t(language, l.hidden ? 'license.show' : 'license.hide')}
                </button>
              </>
            )}
            <button type="button" disabled={busy} onClick={() => change(() => setKeyBlocked(l.id, false))} className="btn-primary">{t(language, 'license.unblock')}</button>
          </div>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); if (reason.trim()) setConfirming(true); }} className="border-t border-white/10 pt-3 space-y-2">
            <Field label={t(language, 'license.blockReason')} value={reason} onChange={setReason} required maxLength={200} />
            <div className="flex justify-end">
              <button type="submit" disabled={busy || !reason.trim()} className="btn-danger-soft">{t(language, 'license.block')}</button>
            </div>
          </form>
        )}
      </div>
      {confirming && <ConfirmBlock number={l.number} language={language} onCancel={() => setConfirming(false)} onConfirm={() => change(() => setKeyBlocked(l.id, true, reason.trim()))} />}
    </Dialog>
  );
};
