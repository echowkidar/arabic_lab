import type { Language } from '../types';
import { t, type I18nKey } from '../i18n';
import { licenseErrorCode, type LicenseStatus } from './licenseApi';
import { license } from '../i18n/license';

/** A translated "why not" for a server error; other errors keep their own message. */
export function licenseErrorText(language: Language, error: unknown): string {
  const code = licenseErrorCode(error);
  const key = `license.err${code}`;
  if (code && key in license) return t(language, key as I18nKey);
  return (error as { message?: string } | null)?.message || String(error);
}

export const statusBadge: Record<LicenseStatus, { className: string; label: I18nKey }> = {
  UNUSED: { className: 'status-offline', label: 'license.unused' },
  ACTIVE: { className: 'status-online', label: 'license.active' },
  BLOCKED: { className: 'status-disabled', label: 'license.blocked' },
};

/** A short code suggested from a lab name ("English Language Lab" -> "eng"). */
export function suggestLabCode(name: string): string {
  const words = name.toLowerCase().match(/[a-z0-9]+/g) || [];
  const word = words.find((w) => !['the', 'lab', 'language', 'department', 'of'].includes(w)) || words[0] || '';
  return word.length >= 2 ? word.slice(0, 3) : '';
}

export const cleanLabCode = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12);
