import type { ParseIssue } from '../csp/model.ts';
import type { Translate } from '../i18n/translator.ts';

/** What the parser noticed, in plain words (`issues.*`). Each deprecated directive has its own story. */
export function issueText(t: Translate, i: ParseIssue): string {
  // report-uri still works, plugin-types does nothing.
  const own = `issues.deprecated.${i.directive ?? ''}`;
  const key = i.code === 'deprecated-directive' && t.has(own) ? own : `issues.${i.code}`;
  return t(key, { directive: i.directive ?? '', value: (i.value ?? '').replace(/'/g, '') });
}
