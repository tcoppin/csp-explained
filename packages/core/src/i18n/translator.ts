import en from './en.json' with { type: 'json' };
import fr from './fr.json' with { type: 'json' };

/**
 * The text the core writes itself (reports, findings, results as data, parsing issues, what was blocked and how to
 * allow it) and the translator that reads messages. It knows nothing about the site: the interface's messages are
 * added to these in `website/src/i18n/index.ts`. Some explanations link to a guide as `[label](/path)`, a path on
 * csp-explained.com: each reader writes it as its own kind of link.
 */
export type CoreMessages = typeof en;
export const LOCALES = ['en', 'fr'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'en';
export type Vars = Record<string, string | number>;
export interface Translate {
  (key: string, vars?: Vars): string;
  readonly locale: Locale;
  /** The keys under a list or group of messages, in order: `t.keys('pages.find.source.steps')`. */
  keys(key: string): string[];
  /** Whether a message exists, for text with a fallback of its own. */
  has(key: string): boolean;
}

// Typed as English: a French file missing a message doesn't compile.
export const CORE_MESSAGES: Record<Locale, CoreMessages> = { en, fr };

export const isLocale = (value: unknown): value is Locale => LOCALES.includes(value as Locale);

function lookup(messages: unknown, key: string): unknown {
  return key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), messages);
}

/** Replaces `{name}` with `vars.name`; unknown names are left as they are. */
export const interpolate = (text: string, vars: Vars = {}) =>
  text.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));

/** A message whose wording depends on `{count}`: `{ "one": "{count} rule", "other": "{count} rules" }`. */
type Plural = { other: string } & Partial<Record<Intl.LDMLPluralRule, string>>;

const isPlural = (value: unknown): value is Plural =>
  !!value && typeof value === 'object' && typeof (value as Plural).other === 'string';

/** The form for `count` in the language's plural rules (French 0 and 1 are singular), `other` when absent. */
function pluralForm(value: Plural, locale: Locale, count: unknown): string {
  if (typeof count !== 'number') return value.other;
  return value[new Intl.PluralRules(locale).select(count)] ?? value.other;
}

/**
 * `t('report.simple.subject', { vendors: 'X' })` → interpolates `{vendors}`; returns the key when missing.
 * A plural message picks its form from `vars.count`.
 */
export function translator(locale: Locale, messages: object = CORE_MESSAGES[locale]): Translate {
  const t = (key: string, vars?: Vars) => {
    const value = lookup(messages, key);
    if (typeof value === 'string') return interpolate(value, vars);
    return isPlural(value) ? interpolate(pluralForm(value, locale, vars?.count), vars) : key;
  };
  const keys = (key: string) => {
    const node = lookup(messages, key);
    return node && typeof node === 'object' ? Object.keys(node).map((k) => `${key}.${k}`) : [];
  };
  const has = (key: string) => {
    const value = lookup(messages, key);
    return typeof value === 'string' || isPlural(value);
  };
  return Object.assign(t, { keys, has, locale });
}
