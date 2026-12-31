import React, { useId } from 'react';
import type { Language } from '../../types';
import { t } from '../../i18n';
import { formatLicenseKey, keyChars } from '../../services/licenseKey';

/** One input that shapes itself into ALAB-XXXXX-XXXXX-XXXXX-XXXXX without moving the caret. */
export const LicenseKeyInput: React.FC<{
  value: string;
  onChange: (key: string) => void;
  language: Language;
  autoFocus?: boolean;
}> = ({ value, onChange, language, autoFocus }) => {
  const id = useId();

  const handle = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    let typed = input.value;
    let caret = input.selectionStart ?? typed.length;
    // Only a dash was deleted: take the character next to it instead, or nothing would happen.
    const inputType = (e.nativeEvent as InputEvent).inputType;
    if (typed.length < value.length && keyChars(typed) === keyChars(value)) {
      if (inputType === 'deleteContentBackward' && caret > 0) {
        typed = typed.slice(0, caret - 1) + typed.slice(caret);
        caret -= 1;
      } else if (inputType === 'deleteContentForward') {
        typed = typed.slice(0, caret) + typed.slice(caret + 1);
      }
    }
    const next = formatLicenseKey(typed);
    // The caret stays behind the same character; a prefix added for the user shifts it by 4.
    const added = next.startsWith('ALAB') && !keyChars(typed).startsWith('ALAB') && next.length > 4 ? 4 : 0;
    let count = keyChars(typed.slice(0, caret)).length + added;
    let pos = 0;
    while (pos < next.length && count > 0) {
      if (next[pos] !== '-') count -= 1;
      pos += 1;
    }
    input.value = next;
    input.setSelectionRange(pos, pos);
    onChange(next);
  };

  return (
    <div>
      <label htmlFor={id} className="field-label">{t(language, 'license.key')}</label>
      <input id={id} value={value} onChange={handle} dir="ltr" autoFocus={autoFocus} required
        autoComplete="off" autoCapitalize="characters" spellCheck={false}
        placeholder="ALAB-XXXXX-XXXXX-XXXXX-XXXXX" className="input w-full font-mono !text-[13px] sm:!text-sm tracking-wide" />
    </div>
  );
};
