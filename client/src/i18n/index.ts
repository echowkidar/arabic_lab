import { Language } from '../types';
import { common } from './common';
import { core } from './core';
import { staff } from './staff';
import { media } from './media';
import { student } from './student';
import { lesson } from './lesson';
import { license } from './license';

type Entry = { en: string; ar: string; ur: string };
const dict = { ...common, ...core, ...staff, ...media, ...student, ...lesson, ...license } as const;

export type I18nKey = keyof typeof dict;

/** Translate a key. */
export function t(lang: Language, key: I18nKey): string {
  const entry = dict[key] as Entry;
  return entry[lang] || entry.en;
}

/** Translate a key and fill {placeholders}: tf(lang, 'core.cabinN', { n: '03' }). */
export function tf(lang: Language, key: I18nKey, vars: Record<string, string | number>): string {
  return t(lang, key).replace(/\{(\w+)\}/g, (_, k) => (k in vars ? String(vars[k]) : `{${k}}`));
}

export function useT(lang: Language) {
  return (key: I18nKey) => t(lang, key);
}

export const isRtl = (lang: Language) => lang === 'ar' || lang === 'ur';
