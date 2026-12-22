import { compare, comparisonOverview, DEFAULT_ORIGIN, overviewSentences, ownToolSelection, selectionsOf, type Comparison, type SecurityFinding, type VendorChange } from '@csp-explained/core';
import { changeSummary, type Audience, type EffectiveChange, type ParseResult, type PolicyDiff } from '@csp-explained/core/csp';
import type { Translate } from '@csp-explained/core/i18n';
import { findingPlace, findingText, riskText } from '@csp-explained/core/reports';
import { AUDIENCES, FAIL_LEVELS, noPolicyText, readOrigin, type FailOn } from './check.ts';
import type { ContentSource } from './content.ts';
import { docMarkdown, docText, type Block, type Doc } from './doc.ts';
import { partsOf, type Part, type Parts } from './parts.ts';
import { choice, pageNotes, readFile, readUrl, type Outcome, type Source } from './input.ts';
import { EXIT, type Io } from './io.ts';
import { pickTools, readOwnTools, toolErrorText } from './selection.ts';
import type { OwnTool } from './config.ts';
import { shownFindings, VERDICT_TONE, type Tone } from './view.ts';

export const COMPARE_FORMATS = ['text', 'json', 'markdown'] as const;
/** The JSON's version: see `JSON_VERSION` in json.ts for what changes it. */
export const COMPARE_JSON_VERSION = 1;
export const SIDES = ['before', 'after'] as const;
export type Side = (typeof SIDES)[number];

/** The options of `compare` once read, from the command line and the config file. */
export interface CompareOptions {
  /** What was given for each side: a file, a page's address, `-` for what is piped in, or the policy itself. */
  sides: string[];
  tool: string[];
  /** The config file's `ownTools`. */
  ownTools: OwnTool[];
  origin?: string;
  failOn?: string;
  audience?: string;
  format?: string;
}

interface Read {
  text: string;
  source: Source;
}

/** A value that names a file rather than a policy: one word, without the quotes and semicolons policies have. */
const looksLikePath = (value: string) => !/[\s;'"]/.test(value.trim());

/** One side: a page, what is piped in, a file (a policy, headers, HTML or a server's configuration), or the policy itself. */
async function readSide(side: Side, given: string, io: Io, t: Translate): Promise<Outcome<Read>> {
  const label = (text: string) => t('cli.check.label', { label: t(`cli.compare.${side}`), text });
  if (/^https?:\/\//i.test(given)) {
    const page = await readUrl(given, io, t);
    if ('error' in page) return { error: label(page.error) };
    const notes = pageNotes(page.ok.source, t);
    if (notes.length > 0) io.err(notes.map(label).join('\n'));
    if (page.ok.text.trim() === '') return { error: label(t('cli.errors.noPolicyUrl', { url: page.ok.source.final })) };
    return page;
  }
  if (given === '-') {
    const piped = await io.stdin();
    if (piped === undefined || piped.trim() === '') return { error: label(t('cli.errors.compare.stdin')) };
    return { ok: { text: piped, source: { kind: 'stdin' } } };
  }
  if (looksLikePath(given)) {
    const file = readFile(given, io, t);
    return 'error' in file ? { error: label(file.error) } : file;
  }
  return { ok: { text: given, source: { kind: 'text' } } };
}

/** Two policies compared: the whole of each side, or the same part of the site on both. */
export interface Compared {
  /** The part, when a side is a server's configuration. */
  title?: string;
  notes: string[];
  /** A part only one of the two files has. */
  only?: Side;
  comparison: Comparison;
}

/** What fails, for `--fail-on`: findings the change adds at that level or above, and tools it holds back (once each). */
export function failures(compared: Compared[], failOn: FailOn) {
  if (failOn === 'never') return { introduced: [], worse: [] };
  const rank = FAIL_LEVELS.indexOf(failOn);
  const introduced = compared.flatMap(({ comparison }) => comparison.introduced.filter((f) => f.level !== 'info' && FAIL_LEVELS.indexOf(f.level) <= rank));
  const worse = [...new Map(compared.flatMap(({ comparison }) => comparison.vendors.filter((v) => v.trend === 'worse')).map((v) => [v.vendor.id, v])).values()];
  return { introduced, worse };
}

const code = (text: string) => `\`${text}\``;
const codes = (list: string[]) => list.map(code).join(' ');

/** How a kind of content's treatment changed, in one line: what is newly allowed or not, and the rule that decides. */
function loadLine(t: Translate, change: EffectiveChange, label: string, audience: Audience): string {
  const parts: string[] = [];
  if (change.kind === 'verdict') {
    parts.push(`${t(`map.verdict.${change.verdictAfter}`)} (${t('compare.changes.was', { verdict: t(`map.verdict.${change.verdictBefore}`) })})`);
  } else if (!change.after) parts.push(t('compare.changes.nowUnrestricted'));
  else {
    if (change.added.length > 0) parts.push(`${t(change.before ? 'compare.changes.newlyAllowed' : 'compare.changes.nowRestricted')} ${codes(change.added)}`);
    if (change.removed.length > 0) parts.push(`${t('compare.changes.noLongerAllowed')} ${codes(change.removed)}`);
    if (change.nonce) parts.push(t(`compare.changes.nonce.${change.nonce}`));
    if (change.hashesAdded) parts.push(`${t('compare.changes.hashesAdded')} ${codes(change.hashesAdded)}`);
    if (change.hashesRemoved) parts.push(`${t('compare.changes.hashesRemoved')} ${codes(change.hashesRemoved)}`);
  }
  const { before, after } = change;
  // Which rule decides is for developers and security teams, as on the site.
  if (audience !== 'simple' && after && before !== after) {
    parts.push(`(${before ? t('compare.changes.decidedBy', { after: code(after), before: code(before) }) : t('compare.changes.decidedByNew', { after: code(after) })})`);
  }
  // Each part is a sentence of its own, but the rule that decides, in brackets, goes with the one before it.
  return t('cli.check.label', { label, text: parts.join('. ').replace(/\. \(/g, ' (') });
}

/** What one pair of policies' change does: notices, then each kind of content, then the other rules. */
function changeBlocks(t: Translate, pair: PolicyDiff, audience: Audience): Block[] {
  const { notices, loads, others } = changeSummary(pair);
  const blocks: Block[] = notices.map((notice) => ({ kind: 'text', text: t(`compare.notice.${notice}`) }));
  if (pair.effective.length === 0 && others.length === 0) blocks.push({ kind: 'text', text: t('compare.changes.nothing') });
  if (loads.length > 0) blocks.push({ kind: 'list', items: loads.map(({ change, types }) => loadLine(t, change, types.map((type) => t(`resources.${type}`)).join(', '), audience)) });
  if (others.length > 0) {
    const items = others.map((d) => {
      const added = d.values.filter((v) => v.status === 'added').map((v) => v.raw);
      const removed = d.values.filter((v) => v.status === 'removed').map((v) => v.raw);
      const parts =
        d.status === 'added'
          ? [`${t('compare.changes.ruleAdded')}${added.length > 0 ? ` ${codes(added)}` : ''}`]
          : d.status === 'removed'
            ? [t('compare.changes.ruleRemoved')]
            : [...(added.length > 0 ? [`${t('compare.changes.valuesAdded')} ${codes(added)}`] : []), ...(removed.length > 0 ? [`${t('compare.changes.valuesRemoved')} ${codes(removed)}`] : [])];
      return t('cli.check.label', { label: code(d.name), text: parts.join('. ') });
    });
    blocks.push({ kind: 'text', text: `**${t('compare.changes.other')}**` }, { kind: 'list', items });
  }
  return blocks;
}

/** "Policy 2 (report-only)", when there are several. */
const policyLabel = (t: Translate, index: number, reportOnly: boolean) => t('analyzer.policy', { index: index + 1 }) + (reportOnly ? ` (${t('analyzer.reportOnlyShort')})` : '');

/** A finding, as a line: its level, where it is, and what it means in this voice. */
export function findingItem(t: Translate, f: SecurityFinding, audience: Audience, tone: Tone, several: boolean): Block {
  const where = [findingPlace(f), several ? `[${policyLabel(t, f.policyIndex, f.reportOnly)}]` : ''].filter(Boolean).join(' ');
  const level = t(`report.security.level.${f.level}`) + (f.maybe ? ` (${t('report.security.maybe')})` : '');
  const text = audience === 'simple' ? riskText(t, f, 'simple') : findingText(t, f);
  return { kind: 'item', tone, title: where ? t('cli.check.label', { label: level, text: code(where) }) : level, body: [{ kind: 'text', text }] };
}

/** A tool's mark: held back by the change, or what it is after it (a blocked tool stays marked so, even if less so). */
const toolTone = (v: VendorChange): Tone => (v.trend === 'worse' ? 'bad' : VERDICT_TONE[v.verdictAfter]);

/** A tool: does it work after the change, and what changed for it. */
function toolItem(t: Translate, v: VendorChange): Block {
  const moved = v.requirements.filter((r) => r.trend !== 'same');
  const verdict = (verdict: string) => t(`cli.verdict.${verdict}`);
  return {
    kind: 'item',
    tone: toolTone(v),
    title: t('cli.check.label', { label: v.vendor.name, text: verdict(v.verdictAfter) }),
    body: [
      { kind: 'text', text: moved.length === 0 ? t('compare.tools.same') : t('compare.tools.was', { verdict: verdict(v.verdictBefore) }) },
      ...(moved.length > 0
        ? [
            {
              kind: 'list' as const,
              items: moved.map((r) =>
                t('cli.check.label', {
                  label: `${t(`resources.${r.after.requirement.type}`)} ${code(r.after.requirement.source)}`,
                  text: `${verdict(r.after.verdict)} (${t('compare.tools.was', { verdict: verdict(r.before.verdict) })})`,
                }),
              ),
            },
          ]
        : []),
    ],
  };
}

/** What one comparison says: what changes, the findings added and fixed, the tools. */
function comparisonBlocks(comparison: Comparison, t: Translate, audience: Audience, failing: ReturnType<typeof failures>): Block[] {
  const several = comparison.policies.length > 1;
  // What the whole change comes to first, as on the site; nothing to sum up when the browser reads both alike.
  const changed = comparison.policies.some((p) => p.status !== 'unchanged');
  const blocks: Block[] = changed ? overviewSentences(t, comparisonOverview(comparison)).map((text): Block => ({ kind: 'text', text })) : [];
  blocks.push({ kind: 'heading', text: t('cli.compare.changes') });
  comparison.policies.forEach((pair, i) => {
    if (several) blocks.push({ kind: 'text', text: `**${policyLabel(t, i, Boolean((pair.after ?? pair.before)?.reportOnly))}**` });
    blocks.push(...changeBlocks(t, pair, audience));
  });

  const introduced = shownFindings(comparison.introduced, audience);
  const fixed = shownFindings(comparison.fixed, audience);
  const findingsSeveral = comparison.after.policies.length > 1 || comparison.before.policies.length > 1;
  blocks.push({ kind: 'heading', text: t('compare.security.introduced') });
  if (introduced.length === 0) blocks.push({ kind: 'text', text: t('compare.security.noneIntroduced') });
  else blocks.push(...introduced.map((f) => findingItem(t, f, audience, failing.introduced.includes(f) ? 'bad' : 'warn', findingsSeveral)));
  blocks.push({ kind: 'heading', text: t('compare.security.fixed') });
  if (fixed.length === 0) blocks.push({ kind: 'text', text: t('compare.security.noneFixed') });
  else blocks.push(...fixed.map((f) => findingItem(t, f, audience, 'good', findingsSeveral)));
  const remaining = shownFindings(comparison.remaining, audience).length;
  if (remaining > 0) blocks.push({ kind: 'text', text: t('compare.security.remaining', { count: remaining }) });

  if (comparison.vendors.length > 0) blocks.push({ kind: 'heading', text: t('cli.check.tools') }, ...comparison.vendors.map((v) => toolItem(t, v)));
  return blocks;
}

/** Everything `compare` says, before it is written as text or Markdown: each part of the site on its own. */
export function compareDoc(compared: Compared[], files: string[], t: Translate, audience: Audience, failOn: FailOn, version: string): Doc {
  const failing = failures(compared, failOn);
  const blocks: Block[] = files.map((text) => ({ kind: 'text', text }));
  for (const c of compared) {
    if (c.title) blocks.push({ kind: 'part', title: c.title });
    if (c.only) blocks.push({ kind: 'text', text: t(`cli.compare.only.${c.only}`) });
    blocks.push(...c.notes.map((text): Block => ({ kind: 'text', text })));
    blocks.push(...comparisonBlocks(c.comparison, t, audience, failing));
  }
  return { title: t('cli.compare.title'), blocks, result: resultOf(t, failing, failOn), footer: { text: t('cli.compare.footer', { version }), credit: t('report.security.attribution') } };
}

function resultOf(t: Translate, failing: ReturnType<typeof failures>, failOn: FailOn): Doc['result'] {
  if (failOn === 'never') return { text: t('cli.result.never'), tone: 'never' };
  const level = t(`report.security.level.${failOn}`).toLowerCase();
  const reasons = [
    ...(failing.introduced.length > 0 ? [t('cli.compare.result.introduced', { count: failing.introduced.length, level })] : []),
    ...(failing.worse.length > 0 ? [t('cli.compare.result.worse', { count: failing.worse.length, tools: failing.worse.map((v) => v.vendor.name).join(', ') })] : []),
  ];
  if (reasons.length === 0) return { text: t('cli.compare.result.passed', { level }), tone: 'good' };
  return { text: t('cli.result.failed', { reasons: new Intl.ListFormat(t.locale, { type: 'conjunction' }).format(reasons) }), tone: 'bad' };
}

const sourceJson = (source: Source) =>
  source.kind === 'url' ? { kind: 'url', url: source.url, final: source.final, status: source.status } : source.kind === 'file' ? { kind: 'file', path: source.path } : { kind: source.kind };

/** For scripts: the core's facts (ids, levels, verdicts), with the text in the chosen language and voice beside them. */
export function compareJson(compared: Compared[], read: Record<Side, Read>, t: Translate, audience: Audience, failOn: FailOn): string {
  const failing = failures(compared, failOn);
  const finding = (f: SecurityFinding) => ({
    id: f.id,
    level: f.level,
    directive: f.directive,
    ...(f.value !== undefined && { value: f.value }),
    policy: f.policyIndex + 1,
    text: audience === 'simple' ? riskText(t, f, 'simple') : findingText(t, f),
  });
  const comparisonJson = (comparison: Comparison) => ({
    policies: comparison.policies.map((pair) => {
      const { notices } = changeSummary(pair);
      return {
        status: pair.status,
        ...(pair.beforeIndex !== undefined && { before: pair.beforeIndex + 1 }),
        ...(pair.afterIndex !== undefined && { after: pair.afterIndex + 1 }),
        reportOnly: Boolean((pair.after ?? pair.before)?.reportOnly),
        notices: notices.map((code) => ({ code, text: t(`compare.notice.${code}`) })),
        changes: pair.effective,
        directives: pair.directives
          .filter((d) => d.status !== 'unchanged')
          .map((d) => ({
            name: d.name,
            status: d.status,
            added: d.values.filter((v) => v.status === 'added').map((v) => v.raw),
            removed: d.values.filter((v) => v.status === 'removed').map((v) => v.raw),
          })),
      };
    }),
    findings: {
      introduced: comparison.introduced.map((f) => ({ ...finding(f), fails: failing.introduced.includes(f) })),
      fixed: comparison.fixed.map(finding),
      remaining: comparison.remaining.map(finding),
    },
    tools: comparison.vendors.map((v) => ({
      id: v.vendor.id,
      name: v.vendor.name,
      before: v.verdictBefore,
      after: v.verdictAfter,
      trend: v.trend,
      requirements: v.requirements
        .filter((r) => r.trend !== 'same')
        .map((r) => ({ type: r.after.requirement.type, source: r.after.requirement.source, before: r.before.verdict, after: r.after.verdict, trend: r.trend })),
    })),
  });
  const json = {
    version: COMPARE_JSON_VERSION,
    passed: failing.introduced.length === 0 && failing.worse.length === 0,
    failOn,
    language: t.locale,
    audience,
    origin: compared[0]!.comparison.origin,
    before: sourceJson(read.before.source),
    after: sourceJson(read.after.source),
    // A configuration's parts each have the fields two policies' comparison has at the top level.
    ...(compared.length === 1 && !compared[0]!.title
      ? comparisonJson(compared[0]!.comparison)
      : { parts: compared.map((c) => ({ where: c.title, ...(c.only && { only: c.only }), notes: c.notes, ...comparisonJson(c.comparison) })) }),
  };
  return `${JSON.stringify(json, null, 2)}\n`;
}

/**
 * The comparisons to make: the two sides as they are, each part of a configuration against the other side's
 * policy, or, when both are configurations, the same part of the site in each (a part only one has is compared with
 * no policy at all).
 */
function pairsOf(before: Parts, after: Parts): { title?: string; notes: string[]; only?: Side; before: string; after: string }[] {
  if (!before.config && !after.config) return [{ notes: [], before: before.parts[0]!.text, after: after.parts[0]!.text }];
  if (!before.config || !after.config) {
    const [plain, config] = before.config ? [after, before] : [before, after];
    const text = plain.parts[0]!.text;
    return config.parts.map((p) => ({ title: p.title, notes: p.notes, before: before.config ? p.text : text, after: before.config ? text : p.text }));
  }
  const byKey = (parts: Part[]) => new Map(parts.map((p) => [p.key, p]));
  const b = byKey(before.parts);
  const a = byKey(after.parts);
  const keys = [...new Set([...b.keys(), ...a.keys()])];
  return keys.map((key) => {
    const pb = b.get(key);
    const pa = a.get(key);
    return {
      title: (pa ?? pb)!.title,
      notes: [...new Set([...(pb?.notes ?? []), ...(pa?.notes ?? [])])],
      ...(!pb && { only: 'after' as const }),
      ...(!pa && { only: 'before' as const }),
      before: pb?.text ?? '',
      after: pa?.text ?? '',
    };
  });
}

/** Why a side has no policy to compare, with its name. */
const noPolicy = (t: Translate, side: Side, parsed: ParseResult) => t('cli.check.label', { label: t(`cli.compare.${side}`), text: noPolicyText(t, { parsed }) });

/** `csp-explained compare`: what changes from one policy to the other, and the exit code. */
export async function runCompare(o: CompareOptions, io: Io, t: Translate, content: ContentSource, version: string): Promise<number> {
  const failOn = choice(t, '--fail-on', o.failOn, FAIL_LEVELS, 'high');
  const audience = choice(t, '--audience', o.audience, AUDIENCES, 'developer');
  const format = choice(t, '--format', o.format, COMPARE_FORMATS, 'text');
  const origin = o.origin === undefined ? undefined : readOrigin(t, o.origin);
  for (const outcome of [failOn, audience, format, ...(origin ? [origin] : [])]) {
    if ('error' in outcome) {
      io.err(outcome.error);
      return EXIT.usage;
    }
  }
  if (!('ok' in failOn && 'ok' in audience && 'ok' in format) || (origin && 'error' in origin)) return EXIT.usage;
  if (o.sides.length !== 2) {
    io.err(t('cli.errors.usage', { detail: t('cli.errors.compare.two', { count: o.sides.length }), command: ' compare' }));
    return EXIT.usage;
  }
  if (o.sides.every((s) => s === '-')) {
    io.err(t('cli.errors.compare.stdinTwice'));
    return EXIT.usage;
  }

  const { vendors } = await content(t.locale);
  const tools = pickTools(vendors, o.tool);
  if ('error' in tools) {
    io.err(toolErrorText(t, tools.error));
    return EXIT.usage;
  }
  const own = readOwnTools(t, o.ownTools);
  if ('error' in own) {
    io.err(own.error);
    return EXIT.usage;
  }

  const read = {} as Record<Side, Read>;
  for (const [i, side] of SIDES.entries()) {
    const outcome = await readSide(side, o.sides[i]!, io, t);
    if ('error' in outcome) {
      io.err(outcome.error);
      return EXIT.usage;
    }
    read[side] = outcome.ok;
  }

  const parts = {} as Record<Side, Parts>;
  for (const side of SIDES) {
    const { source, text } = read[side];
    const outcome = partsOf(text, source.kind === 'file' ? source.path : source.kind === 'stdin' ? '-' : undefined, t);
    if ('error' in outcome) {
      io.err(t('cli.check.label', { label: t(`cli.compare.${side}`), text: outcome.error }));
      return EXIT.usage;
    }
    parts[side] = outcome.ok;
  }

  // Without --origin, 'self' is the page's origin when a side is one: the after one first, as the policy to come.
  const page = [read.after.source, read.before.source].find((s) => s.kind === 'url');
  const self = origin?.ok ?? (page?.kind === 'url' ? new URL(page.final).origin : DEFAULT_ORIGIN);
  const selections = [...selectionsOf(vendors, tools.picked), ...own.ok.map(ownToolSelection)];
  const compared: Compared[] = pairsOf(parts.before, parts.after).map(({ before, after, ...rest }) => ({ ...rest, comparison: compare(before, after, selections, self) }));
  // A side given as a policy must hold one: a configuration's part may send none, which is a change to say.
  for (const side of SIDES) {
    const plain = !parts[side].config;
    const parsed = compared[0]!.comparison[side];
    if (plain && parsed.policies.length === 0) {
      io.err(noPolicy(t, side, parsed));
      return EXIT.usage;
    }
  }

  const failing = failures(compared, failOn.ok);
  if (format.ok === 'json') io.out(compareJson(compared, read, t, audience.ok, failOn.ok));
  else {
    const files = SIDES.flatMap((side) => {
      const config = parts[side].config;
      return config ? [t('cli.check.label', { label: t(`cli.compare.${side}`), text: config.title }), ...config.notes] : [];
    });
    const doc = compareDoc(compared, files, t, audience.ok, failOn.ok, version);
    io.out(format.ok === 'markdown' ? docMarkdown(doc, t) : docText(doc, t, io.colour));
  }
  return failing.introduced.length === 0 && failing.worse.length === 0 ? EXIT.ok : EXIT.failed;
}
