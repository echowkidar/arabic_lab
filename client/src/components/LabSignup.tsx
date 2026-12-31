import React, { useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import type { Language, User } from '../types';
import { t, tf } from '../i18n';
import { registerLab } from '../services/licenseApi';
import { cleanLabCode, licenseErrorText, suggestLabCode } from '../services/licenseText';
import { isCompleteKey } from '../services/licenseKey';
import { BrandMark } from './common/BrandMark';
import { Field } from './common/Field';
import { Notice } from './common/Notice';
import { CopyButton } from './common/CopyButton';
import { LicenseKeyInput } from './common/LicenseKeyInput';

interface LabSignupProps {
  language: Language;
  onDone: (user: User, token: string) => void;
  onCancel: () => void;
}

export const LabSignup: React.FC<LabSignupProps> = ({ language, onDone, onCancel }) => {
  const [key, setKey] = useState('');
  const [form, setForm] = useState({ labName: '', code: '', department: '', professorName: '', username: '', password: '', again: '', cabinPassword: '' });
  const [codeTyped, setCodeTyped] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState<{ user: User; token: string; accounts: string[] } | null>(null);

  const set = (name: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [name]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isCompleteKey(key)) { setError(t(language, 'license.errKEY_INVALID')); return; }
    if (form.password !== form.again) { setError(t(language, 'staff.pwMismatch')); return; }
    setError(null);
    setBusy(true);
    try {
      const { labName, code, department, professorName, username, password, cabinPassword } = form;
      const res = await registerLab({ key, labName, code, department: department || undefined, professorName, username, password, cabinPassword });
      localStorage.setItem('arabic_lab_token', res.token);
      localStorage.setItem(`arabic_lab_device:${username.toLowerCase().trim()}`, res.deviceToken);
      setReady({ user: res.user, token: res.token, accounts: res.createdAccounts });
    } catch (err) {
      setError(licenseErrorText(language, err));
    } finally {
      setBusy(false);
    }
  };

  if (ready) {
    return (
      <div className="glass-panel-elevated p-7 space-y-4">
        <h1 className="text-xl font-semibold text-white">{t(language, 'license.labReady')}</h1>
        <p className="text-sm text-slate-400">{t(language, 'license.labReadyNote')}</p>
        <div>
          <p className="field-label">{t(language, 'license.webAddress')}</p>
          <p dir="ltr" className="font-mono text-sm text-slate-100 break-all">{window.location.origin}</p>
        </div>
        <div>
          <p className="field-label">{t(language, 'license.createdAccounts')}</p>
          <p dir="ltr" className="glass-panel p-3 font-mono text-xs text-slate-200 max-h-40 overflow-y-auto break-words">{ready.accounts.join(', ')}</p>
        </div>
        <CopyButton text={[window.location.origin, ...ready.accounts].join('\n')} language={language} />
        <button type="button" onClick={() => onDone(ready.user, ready.token)} className="btn-primary btn-lg w-full" autoFocus>
          {t(language, 'license.continue')}<ArrowRight className="w-4 h-4 rtl:-scale-x-100" aria-hidden />
        </button>
      </div>
    );
  }

  return (
    <div className="glass-panel-elevated p-7">
      <div className="mb-6">
        <BrandMark size={44} className="mb-4" />
        <h1 className="text-xl font-semibold text-white">{t(language, 'license.signupTitle')}</h1>
        <p className="text-sm text-slate-400 mt-1">{t(language, 'license.signupSub')}</p>
      </div>
      <form onSubmit={submit} className="space-y-4">
        <LicenseKeyInput value={key} onChange={setKey} language={language} autoFocus />
        <Field label={t(language, 'license.labName')} value={form.labName} required
          onChange={(v) => setForm((f) => ({ ...f, labName: v, code: codeTyped ? f.code : suggestLabCode(v) }))} />
        <Field label={t(language, 'license.code')} value={form.code} dir="ltr" required minLength={2} maxLength={12}
          onChange={(v) => { setCodeTyped(true); set('code')(cleanLabCode(v)); }}
          hint={tf(language, 'license.codeHint', { example: `${form.code || 'eng'}-cabin01` })} />
        <Field label={`${t(language, 'license.department')} (${t(language, 'license.optional')})`} value={form.department} onChange={set('department')} />
        <Field label={t(language, 'license.professorName')} value={form.professorName} onChange={set('professorName')} required autoComplete="name" />
        <Field label={t(language, 'license.username')} value={form.username} onChange={set('username')} required dir="ltr"
          autoComplete="username" autoCapitalize="none" spellCheck={false} />
        <Field label={t(language, 'license.password')} type="password" language={language} value={form.password} onChange={set('password')}
          required minLength={6} autoComplete="new-password" />
        <Field label={t(language, 'license.passwordAgain')} type="password" language={language} value={form.again} onChange={set('again')}
          required minLength={6} autoComplete="new-password" />
        <Field label={t(language, 'license.cabinPassword')} hint={t(language, 'license.cabinPasswordHint')} type="password" language={language}
          value={form.cabinPassword} onChange={set('cabinPassword')} required minLength={6} autoComplete="new-password" />
        {error && <Notice>{error}</Notice>}
        <button type="submit" disabled={busy} className="btn-primary btn-lg w-full">
          {t(language, busy ? 'license.creating' : 'license.createLab')}
        </button>
        <button type="button" onClick={onCancel} disabled={busy} className="btn-ghost w-full">
          <ArrowLeft className="w-4 h-4 rtl:-scale-x-100" aria-hidden />{t(language, 'license.backToSignIn')}
        </button>
      </form>
    </div>
  );
};
