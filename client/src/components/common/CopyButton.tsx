import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { Language } from '../../types';
import { t } from '../../i18n';
import { copyText } from '../../services/clipboard';

interface CopyButtonProps {
  text: string;
  language: Language;
  label?: string;
  iconOnly?: boolean;
  className?: string;
}

export const CopyButton: React.FC<CopyButtonProps> = ({ text, language, label, iconOnly, className }) => {
  const [result, setResult] = useState<'copied' | 'failed' | null>(null);
  const name = label || t(language, 'license.copy');
  const shown = result ? t(language, result === 'copied' ? 'license.copied' : 'license.copyFailed') : name;

  const copy = async (e: React.MouseEvent) => {
    e.stopPropagation(); // rows that open on click
    setResult((await copyText(text)) ? 'copied' : 'failed');
    setTimeout(() => setResult(null), 2000);
  };

  const Icon = result === 'copied' ? Check : Copy;
  return (
    <button type="button" onClick={copy} title={shown} aria-label={iconOnly ? name : undefined}
      className={className || (iconOnly ? 'btn-icon btn-sm' : 'btn-outline btn-sm')}>
      <Icon className="w-3.5 h-3.5" aria-hidden="true" />
      {!iconOnly && <span aria-live="polite">{shown}</span>}
    </button>
  );
};
