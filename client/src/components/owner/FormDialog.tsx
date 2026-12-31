import React, { useState } from 'react';
import type { Language } from '../../types';
import { t } from '../../i18n';
import { licenseErrorText } from '../../services/licenseText';
import { Dialog } from '../common/Dialog';
import { Notice } from '../common/Notice';

/** A dialog around one server call: shows its error, keeps the form until it worked. */
export const FormDialog: React.FC<{
  title: string;
  subtitle?: string;
  submitLabel: string;
  language: Language;
  onClose: () => void;
  onSubmit: () => Promise<void>;
  children: React.ReactNode;
}> = ({ title, subtitle, submitLabel, language, onClose, onSubmit, children }) => {
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null); setBusy(true);
    try { await onSubmit(); } catch (err) { setError(err); }
    setBusy(false);
  };

  return (
    <Dialog title={title} subtitle={subtitle} language={language} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        {children}
        {error !== null && <Notice>{licenseErrorText(language, error)}</Notice>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="btn-ghost">{t(language, 'cancel')}</button>
          <button type="submit" disabled={busy} className="btn-primary">{submitLabel}</button>
        </div>
      </form>
    </Dialog>
  );
};
