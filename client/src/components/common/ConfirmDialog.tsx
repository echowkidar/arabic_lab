import React from 'react';
import { TriangleAlert } from 'lucide-react';
import { Language } from '../../types';
import { t } from '../../i18n';

interface ConfirmDialogProps {
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  language: Language;
  onConfirm: () => void;
  onCancel: () => void;
}

// In-app confirmation (window.confirm is suppressed inside the Electron app).
export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({ message, confirmLabel, danger, language, onConfirm, onCancel }) => (
  <div className="modal-backdrop z-[1100]" onClick={onCancel}>
    <div className="glass-panel-elevated w-full max-w-sm p-5" onClick={(e) => e.stopPropagation()} role="alertdialog" aria-modal="true">
      <div className="flex items-start gap-3">
        <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${danger ? 'bg-red-500/10 text-red-400' : 'bg-amber-500/10 text-amber-300'}`}>
          <TriangleAlert className="w-4 h-4" aria-hidden />
        </div>
        <p className="text-sm text-slate-200 leading-relaxed pt-1">{message}</p>
      </div>
      <div className="flex justify-end gap-2 mt-5 pt-4 border-t border-white/10">
        <button onClick={onCancel} className="btn-ghost" autoFocus>{t(language, 'cancel')}</button>
        <button onClick={onConfirm} className={`${danger ? 'btn-danger' : 'btn-primary'}`}>{confirmLabel || t(language, 'confirm')}</button>
      </div>
    </div>
  </div>
);
