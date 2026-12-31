import React, { useState } from 'react';
import { KeyRound } from 'lucide-react';
import type { Language } from '../../types';
import { t, tf } from '../../i18n';
import { addProfessor, createLab, resetProfessorPassword, updateLab, type OwnerLab, type OwnerProfessor } from '../../services/licenseApi';
import { cleanLabCode, suggestLabCode } from '../../services/licenseText';
import { Dialog } from '../common/Dialog';
import { Field } from '../common/Field';
import { CopyButton } from '../common/CopyButton';
import { FormDialog } from './FormDialog';

interface Common {
  language: Language;
  onClose: () => void;
  /** Something changed on the server: reload. */
  onSaved: () => void;
}

export const NewLabDialog: React.FC<Common & { onIssueKey: (labId: string) => void }> = ({ language, onClose, onSaved, onIssueKey }) => {
  const [form, setForm] = useState({ name: '', code: '', department: '', contact: '', professorName: '', username: '', password: '' });
  const [codeTyped, setCodeTyped] = useState(false);
  const [created, setCreated] = useState<OwnerLab | null>(null);
  const set = (name: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [name]: v }));

  if (created) {
    const username = form.username.trim();
    return (
      <Dialog key="created" title={created.name} subtitle={t(language, 'license.handOver')} language={language} onClose={onClose}>
        <dl className="space-y-2 text-sm">
          <div>
            <dt className="text-xs text-slate-400">{t(language, 'license.webAddress')}</dt>
            <dd dir="ltr" className="font-mono text-slate-100 break-all text-start">{window.location.origin}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-400">{t(language, 'license.username')}</dt>
            <dd dir="ltr" className="font-mono text-slate-100 text-start">{username}</dd>
          </div>
        </dl>
        <div className="flex flex-wrap justify-end gap-2 mt-5">
          <CopyButton text={`${t(language, 'license.webAddress')}: ${window.location.origin}\n${t(language, 'license.username')}: ${username}`}
            language={language} className="btn-outline" />
          <button type="button" onClick={onClose} className="btn-ghost">{t(language, 'license.done')}</button>
          <button type="button" onClick={() => onIssueKey(created.id)} className="btn-primary">
            <KeyRound className="w-4 h-4" aria-hidden="true" />{t(language, 'license.issueForLab')}
          </button>
        </div>
      </Dialog>
    );
  }

  const save = async () => {
    const res = await createLab({ ...form, department: form.department || undefined, contact: form.contact || undefined });
    setCreated(res.lab);
    onSaved();
  };

  return (
    <FormDialog title={t(language, 'license.newLab')} submitLabel={t(language, 'license.createLab')} language={language} onClose={onClose} onSubmit={save}>
      <Field label={t(language, 'license.labName')} value={form.name} required
        onChange={(v) => setForm((f) => ({ ...f, name: v, code: codeTyped ? f.code : suggestLabCode(v) }))} />
      <Field label={t(language, 'license.code')} value={form.code} dir="ltr" required minLength={2} maxLength={12}
        onChange={(v) => { setCodeTyped(true); set('code')(cleanLabCode(v)); }}
        hint={tf(language, 'license.codeHint', { example: `${form.code || 'eng'}-cabin01` })} />
      <Field label={t(language, 'license.department')} value={form.department} onChange={set('department')} />
      <Field label={t(language, 'license.contact')} value={form.contact} onChange={set('contact')} />
      <Field label={t(language, 'license.professorName')} value={form.professorName} onChange={set('professorName')} required />
      <Field label={t(language, 'license.username')} value={form.username} onChange={set('username')} required dir="ltr" autoComplete="off" />
      <Field label={t(language, 'license.password')} type="password" language={language} value={form.password} onChange={set('password')}
        required minLength={6} autoComplete="new-password" />
    </FormDialog>
  );
};

export const EditLabDialog: React.FC<Common & { lab: OwnerLab }> = ({ lab, language, onClose, onSaved }) => {
  const [name, setName] = useState(lab.name);
  const [department, setDepartment] = useState(lab.department || '');
  const [contact, setContact] = useState(lab.contact || '');
  return (
    <FormDialog title={t(language, 'license.editLab')} submitLabel={t(language, 'save')} language={language} onClose={onClose}
      onSubmit={async () => { await updateLab(lab.id, { name, department, contact }); onSaved(); onClose(); }}>
      <Field label={t(language, 'license.labName')} value={name} onChange={setName} required />
      <Field label={t(language, 'license.department')} value={department} onChange={setDepartment} />
      <Field label={t(language, 'license.contact')} value={contact} onChange={setContact} />
    </FormDialog>
  );
};

export const AddProfessorDialog: React.FC<Common & { lab: OwnerLab }> = ({ lab, language, onClose, onSaved }) => {
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  return (
    <FormDialog title={t(language, 'license.addProfessor')} subtitle={lab.name} submitLabel={t(language, 'license.addProfessor')}
      language={language} onClose={onClose}
      onSubmit={async () => { await addProfessor(lab.id, { name, username, password }); onSaved(); onClose(); }}>
      <Field label={t(language, 'license.professorName')} value={name} onChange={setName} required />
      <Field label={t(language, 'license.username')} value={username} onChange={setUsername} required dir="ltr" autoComplete="off" />
      <Field label={t(language, 'license.password')} type="password" language={language} value={password} onChange={setPassword}
        required minLength={6} autoComplete="new-password" />
    </FormDialog>
  );
};

export const ResetPasswordDialog: React.FC<Common & { professor: OwnerProfessor }> = ({ professor, language, onClose, onSaved }) => {
  const [password, setPassword] = useState('');
  return (
    <FormDialog title={tf(language, 'staff.resetPasswordFor', { name: professor.name })} submitLabel={t(language, 'staff.savePassword')}
      language={language} onClose={onClose}
      onSubmit={async () => { await resetProfessorPassword(professor.id, password); onSaved(); onClose(); }}>
      <Field label={t(language, 'staff.newPasswordPh')} type="password" language={language} value={password} onChange={setPassword}
        required minLength={6} autoComplete="new-password" />
    </FormDialog>
  );
};
