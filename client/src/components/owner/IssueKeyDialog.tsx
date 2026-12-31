import React, { useState } from 'react';
import type { Language } from '../../types';
import { t, tf } from '../../i18n';
import { issueKey, type OwnerLicense, type OwnerOverview } from '../../services/licenseApi';
import { Dialog } from '../common/Dialog';
import { Field } from '../common/Field';
import { Notice } from '../common/Notice';
import { CopyButton } from '../common/CopyButton';
import { FormDialog } from './FormDialog';

export const IssueKeyDialog: React.FC<{
  overview: OwnerOverview;
  labId?: string;
  language: Language;
  onClose: () => void;
  onSaved: () => void;
}> = ({ overview, labId: initialLab, language, onClose, onSaved }) => {
  const [cabins, setCabins] = useState('10');
  const [labId, setLabId] = useState(initialLab || '');
  const [note, setNote] = useState('');
  const [issued, setIssued] = useState<OwnerLicense | null>(null);

  if (issued) {
    const message = tf(language, issued.lab ? 'license.messageLab' : 'license.messageNew',
      { cabins: issued.cabins, key: issued.key, url: window.location.origin });
    return (
      <Dialog key="issued" title={tf(language, 'license.issued', { number: issued.number, cabins: issued.cabins })}
        subtitle={issued.lab?.name || t(language, 'license.anyLab')} language={language} onClose={onClose}>
        <p dir="ltr" className="glass-panel p-4 text-center font-mono text-base sm:text-xl font-semibold text-white break-all select-all">{issued.key}</p>
        <div className="flex flex-wrap justify-end gap-2 mt-5">
          <CopyButton text={issued.key} language={language} label={t(language, 'license.copyKey')} className="btn-primary" />
          <CopyButton text={message} language={language} label={t(language, 'license.copyMessage')} className="btn-outline" />
          <button type="button" onClick={onClose} className="btn-ghost">{t(language, 'license.done')}</button>
        </div>
      </Dialog>
    );
  }

  const lab = overview.labs.find((l) => l.id === labId);
  const max = overview.maxCabinsPerKey;
  const count = Number(cabins);
  const after = lab ? lab.cabinLimit + count : 0;

  const save = async () => {
    const res = await issueKey({ cabins: count, labId: labId || undefined, note: note.trim() || undefined });
    setIssued(res.license);
    onSaved();
  };

  return (
    <FormDialog title={t(language, 'license.issueKey')} submitLabel={t(language, 'license.issue')} language={language} onClose={onClose} onSubmit={save}>
      <fieldset>
        <legend className="field-label">{t(language, 'license.howMany')}</legend>
        <div className="flex flex-wrap gap-2 mb-2">
          {[10, 20, 25, 40, 50].filter((n) => n <= max).map((n) => (
            <button key={n} type="button" aria-pressed={count === n} onClick={() => setCabins(String(n))}
              className={count === n ? 'btn-primary min-w-14' : 'btn-outline min-w-14'}>{n}</button>
          ))}
        </div>
        <Field label={tf(language, 'license.otherNumber', { max })} type="number" inputMode="numeric" min={1} max={max} step={1}
          required value={cabins} onChange={setCabins} />
      </fieldset>
      <div>
        <label htmlFor="issue-lab" className="field-label">{t(language, 'license.lab')}</label>
        <select id="issue-lab" value={labId} onChange={(e) => setLabId(e.target.value)} className="input w-full">
          <option value="">{t(language, 'license.anyLab')}</option>
          {overview.labs.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.code})</option>)}
        </select>
      </div>
      {lab && count > 0 && (
        <Notice tone={after > overview.maxCabinsPerLab ? 'warning' : 'success'}>
          <p>{tf(language, 'license.labResult', { now: lab.cabinLimit, after })}</p>
          {after > overview.maxCabinsPerLab && <p>{tf(language, 'license.overLimit', { max: overview.maxCabinsPerLab })}</p>}
        </Notice>
      )}
      <Field label={`${t(language, 'license.note')} (${t(language, 'license.optional')})`} value={note} onChange={setNote} maxLength={200} />
    </FormDialog>
  );
};
