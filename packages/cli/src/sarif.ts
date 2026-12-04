import { createHash } from 'node:crypto';
import type { SecurityFinding, VendorCheck } from '@csp-explained/core';
import { decidingCheck, directiveInfo, reportingCheck, shownVerdict, issueLevel, type Audience, type ParseIssue, type Policy, type Span } from '@csp-explained/core/csp';
import type { Translate } from '@csp-explained/core/i18n';
import type { CheckResult } from './check.ts';
import { findingViewer, toolDirective, type CheckView } from './view.ts';

/** The site's pages in the report's language: `https://csp-explained.com/fr/directives/script-src`. */
const SITE = 'https://csp-explained.com';
const page = (t: Translate, path: string) => `${SITE}${t.locale === 'en' ? '' : `/${t.locale}`}${path}`;

interface Region {
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
}

/** Line and column (from 1, as SARIF counts them) of each offset in the file. */
function positions(text: string) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  const at = (offset: number) => {
    let line = starts.length - 1;
    while (starts[line]! > offset) line--;
    return { line: line + 1, column: offset - starts[line]! + 1 };
  };
  return (start: number, end: number): Region => {
    const from = at(start);
    const to = at(end);
    return { startLine: from.line, startColumn: from.column, endLine: to.line, endColumn: to.column };
  };
}

/**
 * Where each policy starts in the file: its text, found in order from `from` (two identical policies are two places).
 * Undefined when the file writes it otherwise (a configuration file's value over several lines).
 */
function policyOffsets(input: string, policies: Policy[], from = 0): (number | undefined)[] {
  return policies.map((p) => {
    const at = input.indexOf(p.text, from);
    if (at === -1) return undefined;
    from = at + p.text.length;
    return at;
  });
}

/** One check written into the SARIF: the policy as given, or one place of a configuration file. */
export interface SarifUnit {
  result: CheckResult;
  view: CheckView;
  /** Where to look for its policies in the file, and to point at when one isn't found there: the place's line. */
  from?: number;
  /** What tells its results apart from another place's, for code scanning: the place's scope. */
  key?: string;
}

/** The span of a directive (and of one of its values) in a policy: the first one browsers use. */
function spanOf(policy: Policy, directive: string | undefined, value?: string): Span | undefined {
  const d = policy.directives.find((x) => x.name === directive && !x.duplicate) ?? policy.directives.find((x) => x.name === directive);
  if (!d) return undefined;
  const v = value === undefined ? undefined : d.values.find((x) => x.raw === value || x.value === value.toLowerCase());
  return v?.span ?? d.span;
}

type Level = 'error' | 'warning' | 'note';

/** GitHub's security severity, which sorts security alerts: high is 7 to 8.9, medium 4 to 6.9, low 0.1 to 3.9. */
const SEVERITY = { high: '8.0', medium: '5.0', low: '3.0', info: '1.0' } as const;

/** The evaluator's findings about the policy's syntax: the parser reports the same, in its own words. */
const SYNTAX = new Set(['unknown-directive', 'missing-semicolon', 'invalid-keyword']);

/** The first sentence, for a rule's title. */
const firstSentence = (text: string) => /^.*?[.!?](?=\s|$)/.exec(text)?.[0] ?? text;

/**
 * The results as SARIF 2.1.0, for GitHub code scanning (`github/codeql-action/upload-sarif`): each finding, blocked
 * tool and thing to check at its place in the policy's file. A result that fails the check is an error; the others
 * are warnings, and notes for information.
 */
export function sarifReport(units: SarifUnit[], t: Translate, audience: Audience, version: string, input: string, path: string): string {
  const region = positions(input);
  const uri = path.split('\\').join('/').replace(/^\.\//, '');
  const rules = new Map<string, object>();
  const results = units.flatMap((unit) => unitResults(unit, t, audience, input, region, uri, rules));

  const sarif = {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: { driver: { name: 'csp-explained', version, semanticVersion: version, informationUri: SITE, rules: [...rules.values()] } },
        results,
        columnKind: 'utf16CodeUnits',
      },
    ],
  };
  return `${JSON.stringify(sarif, null, 2)}\n`;
}

function unitResults(
  { result, view, from = 0, key }: SarifUnit,
  t: Translate,
  audience: Audience,
  input: string,
  region: (start: number, end: number) => Region,
  uri: string,
  rules: Map<string, object>,
) {
  const { analysis: a } = result;
  const say = findingViewer(result, t, audience);
  const starts = policyOffsets(input, a.parsed.policies, from);

  const locate = (policyIndex: number, span: Span | undefined) => {
    const start = starts[policyIndex];
    const policy = a.parsed.policies[policyIndex];
    // Not found as written: the whole line where the place's policy is.
    const lineEnd = input.indexOf('\n', from) === -1 ? input.length : input.indexOf('\n', from);
    const [begin, end] = start === undefined ? [from, lineEnd] : span ? [start + span.start, start + span.end] : [start, start + (policy?.text.length ?? 0)];
    return [{ physicalLocation: { artifactLocation: { uri }, region: region(begin, end) } }];
  };
  const fingerprint = (...parts: (string | number | undefined)[]) =>
    createHash('sha256')
      .update([...(key === undefined ? [] : [key]), ...parts].join('|'))
      .digest('hex')
      .slice(0, 32);

  const rule = (id: string, title: string, full: string, helpUri: string, severity?: string) => {
    if (!rules.has(id)) {
      rules.set(id, {
        id,
        shortDescription: { text: title },
        fullDescription: { text: full },
        helpUri,
        properties: { tags: ['security', 'content-security-policy'], ...(severity && { 'security-severity': severity }) },
      });
    }
    return [...rules.keys()].indexOf(id);
  };
  const directivePage = (name: string | undefined) => (name && directiveInfo(name) ? page(t, `/directives/${name}`) : page(t, '/directives'));

  const failing = new Set(result.failing);
  const findingResult = (f: SecurityFinding, text: string) => {
    const id = `finding/${f.id}`;
    const level: Level = failing.has(f) ? 'error' : f.level === 'info' ? 'note' : 'warning';
    return {
      ruleId: id,
      ruleIndex: rule(id, firstSentence(text), text, directivePage(f.directive), SEVERITY[f.level]),
      level,
      message: { text },
      locations: locate(f.policyIndex, spanOf(a.parsed.policies[f.policyIndex]!, f.directive, f.value)),
      partialFingerprints: { 'cspExplained/v1': fingerprint(id, f.policyIndex, f.directive, f.value) },
    };
  };

  const toolResult = (v: VendorCheck, text: string, lines: string[]) => {
    const shown = shownVerdict(v);
    const id = `tool/${shown}`;
    const level: Level = result.blocked.includes(v) ? 'error' : 'warning';
    const first = v.results.find((r) => shownVerdict(r) === shown);
    const policyIndex = (first && (shown === 'reported' ? reportingCheck(first) : decidingCheck(first))?.policyIndex) ?? 0;
    const message = [`${v.vendor.name}: ${text}.`, ...lines].join('\n');
    return {
      ruleId: id,
      ruleIndex: rule(id, t(`cli.sarif.tool.${shown}`), t(`cli.sarif.tool.${shown}`), page(t, `/vendors/${v.vendor.id}`)),
      level,
      message: { text: message },
      locations: locate(policyIndex, first && spanOf(a.parsed.policies[policyIndex]!, toolDirective(first))),
      partialFingerprints: { 'cspExplained/v1': fingerprint(id, v.vendor.id) },
    };
  };

  const issueResult = (i: ParseIssue, text: string) => {
    const id = `issue/${i.code}`;
    return {
      ruleId: id,
      ruleIndex: rule(id, firstSentence(text), text, directivePage(i.directive)),
      level: (issueLevel(i) === 'check' ? 'warning' : 'note') as Level,
      message: { text },
      locations: locate(i.policyIndex, i.span ?? spanOf(a.parsed.policies[i.policyIndex]!, i.directive, i.value)),
      partialFingerprints: { 'cspExplained/v1': fingerprint(id, i.policyIndex, i.directive, i.value) },
    };
  };

  return [
    ...view.tools.filter((tool) => shownVerdict(tool.check) !== 'allowed').map((tool) => toolResult(tool.check, tool.verdict, tool.lines.map((l) => l.text))),
    ...view.issues.map((i) => issueResult(i.issue, i.text)),
    // Every finding, whatever the voice (code scanning filters by level itself), but mistakes in how the policy is
    // written, which the parser's issues already point at.
    ...a.findings.filter((f) => !SYNTAX.has(f.id)).map((f) => findingResult(f, say(f).text)),
  ];
}
