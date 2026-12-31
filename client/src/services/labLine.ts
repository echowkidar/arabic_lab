import type { LabInfo, Language } from '../types';
import { t } from '../i18n';

/** Whose lab this is, for the line under the app's name. The first lab has it in every language, until the owner renames it. */
export const labLine = (language: Language, lab: LabInfo | null | undefined): string =>
  !lab || (lab.id === 'main' && lab.name === 'Arabic Language Laboratory' && lab.department === 'Department of Arabic')
    ? t(language, 'core.institution')
    : [lab.name, lab.department].filter(Boolean).join(' · ');
