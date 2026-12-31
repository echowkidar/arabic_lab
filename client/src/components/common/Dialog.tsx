import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import type { Language } from '../../types';
import { t } from '../../i18n';
import { useEscape } from '../../services/useEscape';

interface DialogProps {
  title: string;
  subtitle?: string;
  language: Language;
  onClose: () => void;
  wide?: boolean;
  children: React.ReactNode;
}

export const Dialog: React.FC<DialogProps> = ({ title, subtitle, language, onClose, wide, children }) => {
  const id = useId();
  const body = useRef<HTMLDivElement>(null);
  useEscape(onClose);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const el = body.current;
    (el?.querySelector<HTMLElement>('input, select, textarea') || el?.querySelector<HTMLElement>('button') || el)?.focus(); // still loading: the panel itself
    return () => before?.focus();
  }, []);

  return (
    <div className="modal-backdrop">
      <div role="dialog" aria-modal="true" aria-labelledby={id}
        className={`glass-panel-elevated w-full ${wide ? 'max-w-5xl' : 'max-w-lg'} max-h-[92vh] flex flex-col overflow-hidden`}>
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 id={id} className="text-base font-semibold text-white">{title}</h2>
            {subtitle && <p className="text-sm text-slate-400">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="btn-icon" title={t(language, 'close')} aria-label={t(language, 'close')}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <div ref={body} tabIndex={-1} className="p-5 overflow-y-auto outline-none">{children}</div>
      </div>
    </div>
  );
};
