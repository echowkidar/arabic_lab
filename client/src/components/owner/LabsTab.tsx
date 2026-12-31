import React, { useState } from 'react';
import { KeyRound, Pencil, Plus, Power, Trash2, UserPlus } from 'lucide-react';
import type { Language } from '../../types';
import { t, tf } from '../../i18n';
import { deleteLab, setProfessorActive, type OwnerLab, type OwnerProfessor } from '../../services/licenseApi';
import { licenseErrorText } from '../../services/licenseText';
import { formatDateTime } from '../../services/recorder';
import { useEscape } from '../../services/useEscape';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { Notice } from '../common/Notice';
import { AddProfessorDialog, EditLabDialog, NewLabDialog, ResetPasswordDialog } from './LabDialogs';

type Open =
  | { type: 'new' }
  | { type: 'edit' | 'add' | 'delete'; lab: OwnerLab }
  | { type: 'reset'; professor: OwnerProfessor };

const ConfirmDelete: React.FC<{ lab: OwnerLab; language: Language; onConfirm: () => void; onCancel: () => void }> = ({ lab, language, onConfirm, onCancel }) => {
  useEscape(onCancel);
  return (
    <ConfirmDialog message={tf(language, 'license.deleteConfirm', { name: lab.name })} confirmLabel={t(language, 'license.delete')}
      danger language={language} onConfirm={onConfirm} onCancel={onCancel} />
  );
};

const Stat: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div>
    <dt className="text-xs text-slate-400">{label}</dt>
    <dd className="text-sm font-medium text-slate-100 break-words">{children}</dd>
  </div>
);

export const LabsTab: React.FC<{
  labs: OwnerLab[];
  language: Language;
  onChanged: () => void;
  onIssueKey: (labId: string) => void;
}> = ({ labs, language, onChanged, onIssueKey }) => {
  const [open, setOpen] = useState<Open | null>(null);
  const [error, setError] = useState<unknown>(null);
  const close = () => setOpen(null);
  const common = { language, onClose: close, onSaved: onChanged };

  const run = async (action: () => Promise<unknown>) => {
    setError(null);
    try { await action(); onChanged(); } catch (e) { setError(e); }
  };

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button type="button" onClick={() => setOpen({ type: 'new' })} className="btn-primary">
          <Plus className="w-4 h-4" aria-hidden="true" />{t(language, 'license.newLab')}
        </button>
      </div>
      {error !== null && <Notice>{licenseErrorText(language, error)}</Notice>}
      {labs.length === 0 && <p className="glass-panel p-8 text-center text-sm text-slate-400">{t(language, 'license.noLabs')}</p>}

      {labs.map((lab) => (
        <article key={lab.id} className="glass-panel p-4 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-white break-words">
                {lab.name} <span className="count-chip font-mono" dir="ltr">{lab.code}</span>
              </h3>
              <p className="text-sm text-slate-400">{lab.department || '—'}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => onIssueKey(lab.id)} className="btn-outline btn-sm">
                <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />{t(language, 'license.issueKey')}
              </button>
              <button type="button" onClick={() => setOpen({ type: 'edit', lab })} className="btn-outline btn-sm">
                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />{t(language, 'license.edit')}
              </button>
              <button type="button" onClick={() => setOpen({ type: 'add', lab })} className="btn-outline btn-sm">
                <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />{t(language, 'license.addProfessor')}
              </button>
              {lab.canDelete && (
                <button type="button" onClick={() => setOpen({ type: 'delete', lab })} className="btn-danger-soft btn-sm">
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />{t(language, 'license.delete')}
                </button>
              )}
            </div>
          </div>

          <dl className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Stat label={t(language, 'license.activeCabins')}>{lab.cabinLimit}</Stat>
            <Stat label={t(language, 'license.online')}>{lab.onlineCabins}</Stat>
            <Stat label={t(language, 'license.contact')}>{lab.contact || '—'}</Stat>
            <Stat label={t(language, 'license.createdOn')}>{formatDateTime(lab.createdAt).date}</Stat>
          </dl>

          <div className="border-t border-white/10 pt-3">
            <h4 className="text-xs font-semibold text-slate-400 mb-1">{t(language, 'license.professors')}</h4>
            {lab.professors.length === 0 && <p className="text-sm text-slate-500">{t(language, 'license.noProfessors')}</p>}
            <ul className="divide-y divide-white/5">
              {lab.professors.map((p) => (
                <li key={p.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 text-sm">
                    <span className="text-slate-100">{p.name}</span>{' '}
                    <span className="text-slate-400 font-mono" dir="ltr">{p.username}</span>{' '}
                    {!p.isActive && <span className="status-badge status-disabled">{t(language, 'license.disabled')}</span>}
                    <p className="text-xs text-slate-500">{t(language, 'license.lastSignIn')}: {formatDateTime(p.lastLoginAt).date}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => setOpen({ type: 'reset', professor: p })} className="btn-outline btn-sm">
                      <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />{t(language, 'license.resetPassword')}
                    </button>
                    <button type="button" onClick={() => run(() => setProfessorActive(p.id, !p.isActive))}
                      className={`${p.isActive ? 'btn-danger-soft' : 'btn-outline'} btn-sm`}>
                      <Power className="w-3.5 h-3.5" aria-hidden="true" />{t(language, p.isActive ? 'license.disable' : 'license.enable')}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </article>
      ))}

      {open?.type === 'new' && <NewLabDialog {...common} onIssueKey={(id) => { close(); onIssueKey(id); }} />}
      {open?.type === 'edit' && <EditLabDialog {...common} lab={open.lab} />}
      {open?.type === 'add' && <AddProfessorDialog {...common} lab={open.lab} />}
      {open?.type === 'reset' && <ResetPasswordDialog {...common} professor={open.professor} />}
      {open?.type === 'delete' && (
        <ConfirmDelete lab={open.lab} language={language} onCancel={close}
          onConfirm={() => { const { id } = open.lab; close(); run(() => deleteLab(id)); }} />
      )}
    </div>
  );
};
