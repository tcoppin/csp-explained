import type { Audience } from '@csp-explained/core/csp';
import type { Translate } from '@csp-explained/core/i18n';
import { checkRecord } from '@csp-explained/core/reports';
import type { CheckResult } from './check.ts';
import type { FileCheck } from './places.ts';
import type { CheckView } from './view.ts';

/**
 * The format's version. The JSON is an interface: renaming or removing a field, or changing what one means, is a
 * breaking change of the CLI and a new version here. Adding a field isn't. Version 3 counts policies from 1, as `compare`
 * does and as people do ("policy 2").
 */
export const JSON_VERSION = 3;

/**
 * Everything `check` found, for scripts: the data (ids, levels, verdicts, as the core names them) and, beside it, the
 * text in the chosen language and voice. Every finding is there, whatever the voice; `text` follows the voice.
 */
export function jsonReport(result: CheckResult, view: CheckView, t: Translate, audience: Audience): string {
  const json = {
    version: JSON_VERSION,
    passed: result.passed,
    failOn: result.failOn,
    language: t.locale,
    audience,
    origin: result.analysis.origin,
    // Where the policy was read, when it's a page (an added field: the version stays).
    ...(result.source.kind === 'url' && { page: { url: result.source.url, final: result.source.final, status: result.source.status, ignoredMeta: result.source.ignoredMeta } }),
    ...checkJson(result, view, t, audience),
  };
  return `${JSON.stringify(json, null, 2)}\n`;
}

/**
 * A configuration file's places, each checked on its own (since version 2 of the format, without changing it: only
 * this kind of input has them). The top level says whether they all passed; each place has the fields a single
 * policy's check has at the top level, with where it is in the file.
 */
export function placesJson(file: FileCheck, origin: string, t: Translate, audience: Audience): string {
  const json = {
    version: JSON_VERSION,
    passed: file.passed,
    failOn: file.failOn,
    language: t.locale,
    audience,
    origin,
    config: {
      format: file.config.format,
      notes: file.config.notes.map((n) => ({ code: n.code, line: n.line, scope: n.scope ?? null, text: t(`config.notes.${n.code}`) })),
    },
    places: file.places.map((p) => ({
      scope: p.place.scope,
      line: p.place.line,
      headers: p.place.headers,
      notes: p.notes,
      passed: p.checked?.result.passed ?? true,
      ...(p.checked ? checkJson(p.checked.result, p.checked.view, t, audience) : { policies: [], result: t('config.noPolicy') }),
    })),
    result: file.result.text,
  };
  return `${JSON.stringify(json, null, 2)}\n`;
}

/** What one policy's check says: the fields under the format's version, language and voice. */
const checkJson = (result: CheckResult, view: CheckView, t: Translate, audience: Audience) => ({
  ...checkRecord(result.analysis, t, audience, { tools: new Set(result.blocked), findings: new Set(result.failing) }),
  result: view.result.text,
});
