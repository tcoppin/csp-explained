import { CORE_MESSAGES, DEFAULT_LOCALE, isLocale, LOCALES, translator, type Locale, type Translate } from '@csp-explained/core/i18n';
import en from './i18n/en.json' with { type: 'json' };
import fr from './i18n/fr.json' with { type: 'json' };

/** The CLI's own text, under `cli.*`; everything else (findings, verdicts, reports) is the core's. */
export const CLI_MESSAGES: Record<Locale, typeof en> = { en, fr };

/** The core's messages and the CLI's together: a key is in one or the other, never both. */
export const cliTranslator = (locale: Locale): Translate => translator(locale, { ...CORE_MESSAGES[locale], ...CLI_MESSAGES[locale] });

/**
 * The language asked for with `--lang`, else the system's (`LC_ALL`, `LC_MESSAGES`, then `LANG`, as `fr_FR.UTF-8`)
 * when it is one we have, else English. Undefined for a `--lang` we don't have.
 */
export function localeOf(asked: string | undefined, env: Record<string, string | undefined>): Locale | undefined {
  if (asked !== undefined) return isLocale(asked) ? asked : undefined;
  const system = (env.LC_ALL || env.LC_MESSAGES || env.LANG || '').slice(0, 2).toLowerCase();
  return isLocale(system) ? system : DEFAULT_LOCALE;
}

export { LOCALES };
