import { explainViolations, parse, type ExplainedMessages, type ExplainedViolation, type PolicyLine, type ToolUse } from '@csp-explained/core';
import type { Translate } from '@csp-explained/core/i18n';
import type { ContentSource } from './content.ts';
import { choice, readInput } from './input.ts';
import { EXIT, type Io } from './io.ts';
import { markdownFooterText, markdownPlain } from './markdown.ts';
import { markdownText, terminalText } from './site.ts';
import { MARK, painter } from './text.ts';
import type { Tone } from './view.ts';

export const VIOLATION_FORMATS = ['text', 'json', 'markdown'] as const;

/**
 * The format's version, apart from `check`'s. The JSON is an interface: renaming or removing a field, or changing what
 * one means, is a breaking change of the CLI and a new version here. Adding a field isn't.
 */
export const VIOLATIONS_JSON_VERSION = 1;

/** The options of `violations` once read from the command line. */
export interface ViolationsOptions {
  messages?: string;
  file?: string;
  format?: string;
}

/** A line to copy into the policy, with what to do with it. */
export interface LineView {
  caption: string;
  line: string;
}

/** One thing that was blocked, in words: messages in the core's inline syntax, which each format writes its way. */
export interface ItemView {
  explained: ExplainedViolation;
  /** "A script from static.hotjar.com". */
  what: string;
  /** Blocked or reported, by which rule, and how often. */
  status?: string;
  /** What it means and the safe way to allow it, a paragraph each. */
  text: string[];
  /** The quicker way, and what it costs: after the safe way. */
  weaker?: { label: string; risk: string; how: string | LineView };
  tone: Tone;
  /** From the site: something to change. An extension or another site's frame isn't. */
  site: boolean;
}

export interface ViolationsView {
  items: ItemView[];
  lines: { title: string; intro: string; lines: LineView[]; note?: string };
  passed: boolean;
  result: { text: string; tone: Tone };
}

const listOf = (t: Translate, items: string[]) => new Intl.ListFormat(t.locale, { type: 'conjunction' }).format(items);

/** A tool's uses, one entry per tool. */
function byVendor(uses: ToolUse[]): ToolUse[][] {
  const groups = new Map<string, ToolUse[]>();
  for (const u of uses) groups.set(u.vendor.id, [...(groups.get(u.vendor.id) ?? []), u]);
  return [...groups.values()];
}

/** What was blocked, in a few words: the message for its case. */
function whatOf(e: ExplainedViolation, t: Translate): string {
  const v = e.violation;
  const key =
    e.case === 'extension' || e.case === 'ancestors' ? e.case : e.case === 'trusted-types' ? `trusted.${v.trustedType ?? 'unknown'}` : v.kind === 'url' ? v.type : v.kind;
  return t(`violations.what.${key}`, { host: e.host ?? '', count: e.count });
}

/** Where the fix is: the line below, or what to add where (when the browser didn't quote the rule). */
function fixText(e: ExplainedViolation, t: Translate): string[] {
  const fix = e.fix;
  if (!fix) return [];
  return [
    fix.inLines
      ? t('violations.inLinesBelow', { directive: fix.directive, count: e.count })
      : t(fix.created ? 'violations.fixAddCreated' : 'violations.fixAdd', { add: fix.add.join(' '), directive: fix.directive }),
  ];
}

/** What it means for this case, and the safe way to allow it. */
function bodyOf(e: ExplainedViolation, t: Translate): string[] {
  const v = e.violation;
  switch (e.case) {
    case 'extension':
      return [t('violations.extension', { host: e.host ?? '' })];
    case 'ancestors':
      return [t('violations.ancestors', { host: e.host ?? v.url ?? '' })];
    case 'handler':
      return [t('violations.handler')];
    case 'style-attr':
      return [t('violations.styleAttr')];
    case 'trusted-types':
      return [
        t('violations.tt', { what: t(`violations.ttWhat.${v.trustedType ?? 'unknown'}`) }),
        ...(v.sink ? [t('violations.ttSink', { sink: v.sink })] : []),
        ...byVendor(e.tools).map(([u]) => t('violations.ttTool', { vendor: u!.vendor.name, id: u!.vendor.id })),
      ];
    case 'inline':
      return [t(e.fix ? 'violations.hash' : 'cli.violations.noHash'), ...fixText(e, t)];
    case 'eval':
      return [
        ...(e.tools.length > 0 ? [t('violations.evalTools', { tools: listOf(t, e.tools.map((u) => `${u.vendor.name} (${u.feature.label})`)) })] : []),
        t('violations.evalBest'),
      ];
    case 'address':
      return [
        ...(e.tools.length > 0
          ? byVendor(e.tools).map((uses) => t('violations.tool', { vendor: uses[0]!.vendor.name, id: uses[0]!.vendor.id, features: listOf(t, uses.map((u) => u.feature.label)) }))
          : [t('violations.noTool')]),
        ...fixText(e, t),
        ...(e.weaker ? [t('violations.schemeBest')] : []),
      ];
  }
}

function itemView(e: ExplainedViolation, t: Translate): ItemView {
  const v = e.violation;
  const site = e.case !== 'extension' && e.case !== 'ancestors';
  const directive = v.directive ?? v.effective ?? '';
  // Repeats of one message; a group of inline blocks counts its blocks in its name instead.
  const repeats = e.count === 1 ? v.count : 0;
  const status =
    site && directive
      ? [
          t(v.reportOnly ? 'violations.reported' : 'violations.blocked', { directive }),
          // Said once: the note under a created rule says it already.
          ...(v.directive === 'default-src' && v.effective && !e.fix?.inLines ? [t('violations.fallback', { directive: v.directive, effective: v.effective })] : []),
          ...(repeats > 1 ? [t('violations.seen', { count: repeats })] : []),
        ].join(' ')
      : undefined;
  const text = [...bodyOf(e, t), ...(e.fix && !e.fix.inLines && v.reportOnly ? [t('violations.reportOnlyFix')] : [])];

  const w = e.weaker;
  let weaker: ItemView['weaker'];
  if (w?.ignored) text.push(t('violations.inlineIgnored', { directive: w.directive }));
  else if (w) {
    const add = w.add.join(' ');
    weaker = {
      label: t('violations.weaker.show'),
      risk: t(`violations.weaker.risk.${w.risk}`, { add, directive: w.directive }),
      how: w.line
        ? { caption: t(`violations.weaker.${w.created ? 'add' : 'replace'}${v.reportOnly ? 'ReportOnly' : ''}`, { directive: w.directive }), line: w.line }
        : t(w.created ? 'violations.fixAddCreated' : 'violations.fixAdd', { add, directive: w.directive }),
    };
  }
  return { explained: e, what: whatOf(e, t), ...(status && { status }), text, ...(weaker && { weaker }), tone: !site ? 'good' : v.reportOnly ? 'warn' : 'bad', site };
}

const lineView = (l: PolicyLine, t: Translate): LineView => ({
  caption: t(`violations.lines.${l.created ? 'add' : 'replace'}${l.reportOnly ? 'ReportOnly' : ''}`, { directive: l.directive }),
  line: l.line,
});

export function violationsView(explained: ExplainedMessages, t: Translate): ViolationsView {
  const items = explained.items.map((e) => itemView(e, t));
  const fromDefault = explained.lines.find((l) => l.created && l.directive !== 'style-src-attr');
  const failing = items.filter((i) => i.site).length;
  return {
    items,
    lines: {
      title: t('violations.lines.title'),
      intro: t('violations.lines.intro'),
      lines: explained.lines.map((l) => lineView(l, t)),
      ...(fromDefault && { note: t('violations.createdNote', { directive: fromDefault.directive }) }),
    },
    passed: failing === 0,
    result: failing === 0 ? { text: t('cli.violations.result.passed'), tone: 'good' } : { text: t('cli.violations.result.failed', { count: failing }), tone: 'bad' },
  };
}

/** Words that introduce what follows: "Replace your script-src rule with:", with the language's colon. */
const captionOf = (t: Translate) => (text: string) => t('cli.check.label', { label: text, text: '' }).trimEnd();

/** In the terminal: each thing blocked, then the lines to copy, then the result. */
export function violationsText(view: ViolationsView, t: Translate, colour: boolean): string {
  const paint = painter(colour);
  const heading = captionOf(t);
  const say = (text: string) => terminalText(t, text);
  const out: string[] = [];
  for (const item of view.items) {
    out.push(paint(item.tone, `${MARK[item.tone]} ${say(item.what)}`));
    if (item.status) out.push(`    ${say(item.status)}`);
    for (const p of item.text) out.push(`    ${say(p)}`);
    if (item.weaker) {
      const { label, risk, how } = item.weaker;
      out.push(`    ${t('cli.check.label', { label: paint('warn', label), text: say(risk) })}`);
      out.push(typeof how === 'string' ? `      ${say(how)}` : `      ${heading(say(how.caption))}\n        ${how.line}`);
    }
    out.push('');
  }
  if (view.lines.lines.length > 0) {
    out.push(paint('bold', view.lines.title), `  ${say(view.lines.intro)}`, '');
    for (const l of view.lines.lines) out.push(`  ${heading(say(l.caption))}`, `    ${paint('good', l.line)}`, '');
    if (view.lines.note) out.push(`  ${say(view.lines.note)}`, '');
  }
  out.push(paint(view.result.tone, `${MARK[view.result.tone]} ${view.result.text}`));
  return `${out.join('\n')}\n`;
}

/** In Markdown, for a CI job's summary or a pull request comment: the same parts. */
export function violationsMarkdown(view: ViolationsView, t: Translate, version: string): string {
  const heading = captionOf(t);
  const say = (text: string) => markdownText(t, text);
  const out = [`## ${t('cli.violations.title')}`, '', `**${MARK[view.result.tone]} ${markdownPlain(view.result.text)}**`];
  for (const item of view.items) {
    out.push('', `### ${MARK[item.tone]} ${say(item.what)}`, '');
    if (item.status) out.push(say(item.status), '');
    for (const p of item.text) out.push(say(p), '');
    if (item.weaker) {
      const { label, risk, how } = item.weaker;
      out.push(`**${heading(label)}** ${say(risk)}`, '');
      out.push(...(typeof how === 'string' ? [say(how)] : [heading(say(how.caption)), '', '```', how.line, '```']), '');
    }
    out.pop();
  }
  if (view.lines.lines.length > 0) {
    out.push('', `### ${view.lines.title}`, '', say(view.lines.intro));
    for (const l of view.lines.lines) out.push('', heading(say(l.caption)), '', '```', l.line, '```');
    if (view.lines.note) out.push('', say(view.lines.note));
  }
  out.push('', markdownFooterText(t('cli.violations.footer', { version }), t('cli.credit')));
  return `${out.join('\n')}\n`;
}

/** For scripts: the data, as the core names it, and the text beside it, as in the terminal. */
export function violationsJson(explained: ExplainedMessages, view: ViolationsView, t: Translate): string {
  const say = (text: string) => terminalText(t, text);
  const json = {
    version: VIOLATIONS_JSON_VERSION,
    passed: view.passed,
    language: t.locale,
    items: view.items.map(({ explained: e, what, status, text, weaker, site }) => ({
      case: e.case,
      site,
      kind: e.violation.kind,
      type: e.violation.type,
      url: e.violation.url ?? null,
      host: e.host ?? null,
      directive: e.violation.directive ?? null,
      effective: e.violation.effective ?? null,
      reportOnly: e.violation.reportOnly,
      count: e.count,
      seen: e.violation.count,
      tools: e.tools.map((u) => ({ id: u.vendor.id, name: u.vendor.name, feature: u.feature.id, source: u.source })),
      fix: e.fix ?? null,
      weaker: e.weaker ?? null,
      message: e.violation.text,
      what: say(what),
      text: [...(status ? [status] : []), ...text].map(say),
      ...(weaker && { weakerText: say(weaker.risk) }),
    })),
    lines: explained.lines.map(({ directive, created, reportOnly, line }) => ({ directive, created, reportOnly, line })),
    policies: explained.fixed,
    result: view.result.text,
  };
  return `${JSON.stringify(json, null, 2)}\n`;
}

/** `csp-explained violations`: explains what the browser blocked, and gives the exit code. */
export async function runViolations(o: ViolationsOptions, io: Io, t: Translate, content: ContentSource, version: string): Promise<number> {
  const format = choice(t, '--format', o.format, VIOLATION_FORMATS, 'text');
  if ('error' in format) {
    io.err(format.error);
    return EXIT.usage;
  }
  const input = await readInput({ text: o.messages, file: o.file }, io, t, { twice: t('cli.errors.violations.twice'), none: t('cli.errors.violations.none') });
  if ('error' in input) {
    io.err(input.error);
    return EXIT.usage;
  }
  const { vendors } = await content(t.locale);
  const explained = explainViolations(input.ok.text, vendors);
  if (explained.items.length === 0) {
    // A policy given by mistake: one rule the browser knows is enough to say so.
    const policy = parse(input.ok.text).policies.some((p) => p.directives.some((d) => d.known));
    io.err(t(policy ? 'cli.errors.violations.policy' : 'cli.errors.violations.notFound'));
    return EXIT.usage;
  }
  const view = violationsView(explained, t);
  if (format.ok === 'json') io.out(violationsJson(explained, view, t));
  else if (format.ok === 'markdown') io.out(violationsMarkdown(view, t, version));
  else io.out(violationsText(view, t, io.colour));
  return view.passed ? EXIT.ok : EXIT.failed;
}
