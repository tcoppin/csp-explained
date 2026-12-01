import { CORE_MESSAGES, DEFAULT_LOCALE, isLocale, LOCALES, translator as translatorOf, type Locale, type Translate } from '@csp-explained/core/i18n';
import en from './en.json';
import enPages from './en.pages.json';
import fr from './fr.json';
import frPages from './fr.pages.json';

export { DEFAULT_LOCALE, interpolate, isLocale, LOCALES } from '@csp-explained/core/i18n';
export type { Locale, Translate, Vars } from '@csp-explained/core/i18n';

/** The interface's text. With the core's (`packages/core/src/i18n/`), it is all the browser downloads. */
export type Messages = typeof en;
/** The pages' long-form copy (`pages.*`), rendered at build time only. */
export type PageMessages = typeof enPages;

type Group = Record<string, unknown>;
const isGroup = (value: unknown): value is Group => !!value && typeof value === 'object';

/** Both sets of messages as one: a group can have some messages in each. No message is in both (a test checks). */
function merge(a: Group, b: Group): Group {
  const out = { ...a };
  for (const [key, value] of Object.entries(b)) {
    const own = out[key];
    out[key] = isGroup(own) && isGroup(value) ? merge(own, value) : value;
  }
  return out;
}

// Typed as English: a French file missing a message doesn't compile.
const INTERFACE: Record<Locale, Messages> = { en, fr };
const MESSAGES: Record<Locale, Group> = { en: merge(INTERFACE.en, CORE_MESSAGES.en), fr: merge(INTERFACE.fr, CORE_MESSAGES.fr) };
const PAGE_MESSAGES: Record<Locale, PageMessages> = { en: enPages, fr: frPages };

/** Each language's name in that language, for the language switch. */
export const LOCALE_NAMES: Record<Locale, string> = { en: 'English', fr: 'Français' };

/** The locale of a page: `Astro.currentLocale`, or the default when absent or unknown. */
export const localeOf = (value: string | undefined): Locale => (isLocale(value) ? value : DEFAULT_LOCALE);

/**
 * A path within the site, in a language: English at the root, other languages under `/<locale>`, without a
 * trailing slash like the rest of the site's links. `localePath('fr', '/#v=gtm')` → `/fr#v=gtm`.
 */
export function localePath(locale: Locale, path: string): string {
  const bare = stripLocale(path);
  if (locale === DEFAULT_LOCALE) return bare;
  return bare.startsWith('/#') || bare === '/' ? `/${locale}${bare.slice(1)}` : `/${locale}${bare}`;
}

/** The path without its language prefix: `/fr/learn` → `/learn`, `/fr` and `/fr/` → `/`. */
export function stripLocale(path: string): string {
  const m = /^\/([a-z]{2})(\/.*|#.*)?$/.exec(path);
  if (!m || !isLocale(m[1]) || m[1] === DEFAULT_LOCALE) return path;
  const rest = m[2] ?? '';
  return rest === '' || rest === '/' ? '/' : rest.startsWith('#') ? `/${rest}` : rest;
}

/** `getStaticPaths` for a page that exists in every language (`src/pages/[...lang]/`). */
export const localeParams = () => LOCALES.map((l) => ({ params: { lang: l === DEFAULT_LOCALE ? undefined : l } }));

/** The translator for the site: the interface's messages and the core's, under the same keys. */
export const translator = (locale: Locale, messages: object = MESSAGES[locale]): Translate => translatorOf(locale, messages);

/** The translator for an Astro page or component, with the page copy: `const t = translatorFor(Astro)`. */
export function translatorFor(astro: { currentLocale?: string }): Translate {
  const locale = localeOf(astro.currentLocale);
  return translator(locale, { ...MESSAGES[locale], pages: PAGE_MESSAGES[locale] });
}
