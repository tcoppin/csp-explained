import type { ParseResult } from '../csp/model.ts';
import type { Translate } from '../i18n/translator.ts';

/** A page's answer, as `pageInput` read it. */
export interface PageRead {
  /** As asked for. */
  url: string;
  /** The address that answered, after redirects. */
  final: string;
  status: number;
  /** CSP <meta> tags outside the <head>, which browsers ignore. */
  ignoredMeta: number;
}

/**
 * What to say beside a policy read from a page: a redirect, an error status (an error page may send other headers than
 * the page), <meta> tags browsers ignore.
 */
export function pageNotes(page: PageRead, t: Translate): string[] {
  return [
    ...(page.final !== new URL(page.url).href ? [t('report.page.redirected', { url: page.url, final: page.final })] : []),
    ...(page.status >= 400 ? [t('report.page.status', { url: page.final, status: page.status })] : []),
    ...(page.ignoredMeta > 0 ? [t('report.page.ignoredMeta', { count: page.ignoredMeta })] : []),
  ];
}

/** Why a text holds no policy: headers or HTML without one, a redirect's headers, an error message, or no directive. */
export type NoPolicy = { code: 'html' | 'redirect' | 'headers' | 'empty' } | { code: 'violation'; directive?: string };

export function noPolicyReason(parsed: Pick<ParseResult, 'input' | 'issues'>): NoPolicy {
  if (parsed.issues.some((i) => i.code === 'no-policy-found')) {
    if (parsed.issues.some((i) => i.code === 'html-without-policy')) return { code: 'html' };
    // A redirect usually sends no policy: the page it leads to does.
    const redirect = /^\s*HTTP\/[\d.]+\s+3\d\d\b/i.test(parsed.input) && /^\s*location\s*:/im.test(parsed.input);
    return { code: redirect ? 'redirect' : 'headers' };
  }
  const violation = parsed.issues.find((i) => i.code === 'violation-message');
  if (!violation) return { code: 'empty' };
  return { code: 'violation', ...(violation.directive && { directive: violation.directive }) };
}
