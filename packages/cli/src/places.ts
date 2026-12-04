import type { SecurityFinding, VendorCheck } from '@csp-explained/core';
import type { ConfigFile, ConfigNote, PolicyPlace } from '@csp-explained/core/csp';
import type { Translate } from '@csp-explained/core/i18n';
import type { CheckResult, FailOn } from './check.ts';
import { markdownBody, markdownCode, markdownFooter, markdownPlain, resultMarkdown } from './markdown.ts';
import { MARK, painter, resultLine, textBody } from './text.ts';
import { resultOf, type CheckView } from './view.ts';

/**
 * A configuration file (nginx, Apache, `_headers`, `vercel.json`) sends different policies to different parts of a
 * site: each place is checked on its own, and the command fails when one of them does. A place that sends no policy
 * (nginx dropping it, a header removed) is said, with why, but fails nothing by itself.
 */
export interface PlaceCheck {
  place: PolicyPlace;
  /** `server example.com › location /admin/ (line 21)`. */
  title: string;
  /** What the file's notes say about this place. */
  notes: string[];
  /** Its check, when it sends a policy. */
  checked?: { result: CheckResult; view: CheckView };
}

export interface FileCheck {
  config: ConfigFile;
  /** `nginx.conf: nginx, 3 places`. */
  title: string;
  /** The notes about the whole file (an include, several rules). */
  notes: string[];
  places: PlaceCheck[];
  failOn: FailOn;
  passed: boolean;
  /** Each tool blocked somewhere, once. */
  blocked: VendorCheck[];
  failing: SecurityFinding[];
  result: CheckView['result'];
}

const sameScope = (a: string[] | undefined, b: string[]) => a !== undefined && a.length === b.length && a.every((s, i) => s === b[i]);

export function fileCheck(config: ConfigFile, file: string, failOn: FailOn, t: Translate, check: (place: PolicyPlace) => { result: CheckResult; view: CheckView } | undefined): FileCheck {
  const note = (n: ConfigNote) => t(`config.notes.${n.code}`);
  const places = config.places.map((place): PlaceCheck => {
    const where = place.scope.length > 0 ? place.scope.join(' › ') : t('config.everywhere');
    const checked = place.headers.length > 0 ? check(place) : undefined;
    return {
      place,
      title: t('cli.config.place', { where, line: place.line }),
      notes: [...new Set(config.notes.filter((n) => sameScope(n.scope, place.scope)).map(note))],
      ...(checked && { checked }),
    };
  });
  const results = places.flatMap((p) => (p.checked ? [p.checked.result] : []));
  const blocked = [...new Map(results.flatMap((r) => r.blocked).map((v) => [v.vendor.id, v])).values()];
  const failing = results.flatMap((r) => r.failing);
  const passed = results.every((r) => r.passed);
  return {
    config,
    title: t('cli.config.title', { file, format: t(`config.formats.${config.format}`), count: places.length }),
    notes: [...new Set(config.notes.filter((n) => n.scope === undefined || !places.some((p) => sameScope(n.scope, p.place.scope))).map(note))],
    places,
    failOn,
    passed,
    blocked,
    failing,
    result: resultOf({ failOn, passed, blocked, failing }, t),
  };
}

export function placesText(file: FileCheck, t: Translate, colour: boolean): string {
  const paint = painter(colour);
  const out: string[] = [paint('bold', file.title)];
  for (const n of file.notes) out.push(`  ${paint('warn', `${MARK.warn} ${n}`)}`);
  for (const place of file.places) {
    out.push('', paint('bold', `━━ ${place.title}`));
    if (!place.checked) out.push(`  ${paint('warn', `${MARK.warn} ${t('config.noPolicy')}`)}`);
    for (const n of place.notes) out.push(`  ${paint('warn', `${MARK.warn} ${n}`)}`);
    if (place.checked) out.push(...textBody(place.checked.view, t, colour).flatMap((block) => block.split('\n')).map((line) => (line === '' ? line : `  ${line}`)));
  }
  out.push('', resultLine(file.result, colour));
  return `${out.join('\n')}\n`;
}

export function placesMarkdown(file: FileCheck, t: Translate, version: string): string {
  const out: string[] = [`## ${t('cli.check.title')}`, '', resultMarkdown(file.result), '', markdownPlain(file.title)];
  if (file.notes.length > 0) out.push('', ...file.notes.map((n) => `- ${MARK.warn} ${markdownPlain(n)}`));
  for (const place of file.places) {
    out.push('', `### ${markdownCode(place.title)}`);
    const lines = [...(place.checked ? [] : [t('config.noPolicy')]), ...place.notes];
    if (lines.length > 0) out.push('', ...lines.map((n) => `- ${MARK.warn} ${markdownPlain(n)}`));
    if (place.checked) out.push('', resultMarkdown(place.checked.view.result), ...markdownBody(place.checked.view, t, 4));
  }
  out.push(...markdownFooter(t, version));
  return `${out.join('\n')}\n`;
}
