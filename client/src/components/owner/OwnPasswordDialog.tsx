import React, { useState } from 'react';
import type { Language } from '../../types';
import { t } from '../../i18n';
import { changeOwnPassword, emitAuthFailure } from '../../services/api';
import { Dialog } from '../common/Dialog';
import { Field } from '../common/Field';
import { Notice } from '../common/Notice';

export const OwnPasswordDialog: React.FC<{ language: Language; onClose: () => void }> = ({ language, onClose }) => {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next !== again) { setError(t(language, 'staff.pwMismatch')); return; }
    setError(null); setSaving(true);
    try {
      await changeOwnPassword(current, next);
      emitAuthFailure('PASSWORD_CHANGED'); // to the sign-in page, even if the live connection is down
    } catch (err) { setError((err as Error).message); setSaving(false); }
  };

  return (
    <Dialog title={t(language, 'staff.changeMine')} subtitle={t(language, 'staff.changeMineNote')} language={language} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <Field label={t(language, 'staff.currentPassword')} type="password" language={language} value={current} onChange={setCurrent} required autoComplete="current-password" />
        <Field label={t(language, 'staff.newPasswordPh')} type="password" language={language} value={next} onChange={setNext} required minLength={6} autoComplete="new-password" />
        <Field label={t(language, 'staff.repeatPassword')} type="password" language={language} value={again} onChange={setAgain} required minLength={6} autoComplete="new-password" />
        {error && <Notice>{error}</Notice>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-ghost">{t(language, 'cancel')}</button>
          <button type="submit" disabled={saving} className="btn-primary">{t(language, 'staff.savePassword')}</button>
        </div>
      </form>
    </Dialog>
  );
};
