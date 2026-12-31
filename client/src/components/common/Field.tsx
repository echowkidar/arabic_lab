import React, { useId, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import type { Language } from '../../types';
import { t } from '../../i18n';

type FieldProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: React.ReactNode;
  /** Needed for type="password": labels the show / hide button. */
  language?: Language;
};

/** Labelled input; a password gets a show / hide button. */
export const Field: React.FC<FieldProps> = ({ label, value, onChange, hint, language, type = 'text', className = '', ...rest }) => {
  const id = useId();
  const [shown, setShown] = useState(false);
  const isPassword = type === 'password';
  const toggle = language && t(language, shown ? 'license.hidePassword' : 'license.showPassword');
  return (
    <div>
      <label htmlFor={id} className="field-label">{label}</label>
      <div className="flex gap-2">
        <input id={id} {...rest} type={isPassword && shown ? 'text' : type} value={value} onChange={(e) => onChange(e.target.value)}
          aria-describedby={hint ? `${id}-hint` : undefined} className={`input w-full min-w-0 ${className}`} />
        {isPassword && language && (
          <button type="button" onClick={() => setShown(!shown)} className="btn-icon" title={toggle} aria-label={toggle} aria-pressed={shown}>
            {shown ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
          </button>
        )}
      </div>
      {hint && <p id={`${id}-hint`} className="text-xs text-slate-400 mt-1">{hint}</p>}
    </div>
  );
};
