import React, { useState } from 'react';
import { KeyRound } from 'lucide-react';
import type { Language } from '../types';
import { t, tf } from '../i18n';
import { setCabinPassword } from '../services/api';
import { ConfirmDialog } from './common/ConfirmDialog';
import { Field } from './common/Field';

interface Props {
  /** Cabin accounts of the lab, and how many of their PCs are signed in at the moment. */
  accounts: number;
  online: number;
  language: Language;
  onCancel: () => void;
  onDone: (changed: number) => void;
}

/** One new password for every cabin account of the lab. */
export const CabinPasswordForm: React.FC<Props> = ({ accounts, online, language, onCancel, onDone }) => {
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const check = (e: React.FormEvent) => {
    e.preventDefault();
    if (next !== again) { setErr(t(language, 'staff.pwMismatch')); return; }
    setErr(null);
    setAsking(true);
  };
  const save = async () => {
    setAsking(false);
    setSaving(true);
    try {
      onDone((await setCabinPassword(next)).changed);
    } catch (e) {
      setErr(e instanceof Error && e.message ? e.message : t(language, 'staff.resetFail'));
      setSaving(false);
    }
  };

  const field = { type: 'password', language, required: true, minLength: 6, autoComplete: 'new-password' } as const;
  return (
    <form onSubmit={check} className="glass-panel p-4 space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-slate-400" aria-hidden="true" />{t(language, 'staff.allCabinsPw')}
        </h3>
        <p className="text-xs text-slate-400 mt-1 leading-relaxed">{t(language, 'staff.allCabinsPwNote')}</p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <Field {...field} label={t(language, 'staff.newPasswordPh')} value={next} onChange={setNext} autoFocus />
        <Field {...field} label={t(language, 'staff.repeatPassword')} value={again} onChange={setAgain} />
      </div>
      {err && <div className="text-sm text-red-300 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2" role="alert">{err}</div>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="btn-ghost">{t(language, 'cancel')}</button>
        <button type="submit" disabled={saving} className="btn-primary">{t(language, 'staff.savePassword')}</button>
      </div>
      {asking && (
        <ConfirmDialog language={language} danger={online > 0} confirmLabel={t(language, 'staff.savePassword')}
          message={tf(language, online > 0 ? 'staff.allCabinsPwAskOnline' : 'staff.allCabinsPwAsk', { n: accounts, online })}
          onCancel={() => setAsking(false)} onConfirm={() => void save()} />
      )}
    </form>
  );
};
