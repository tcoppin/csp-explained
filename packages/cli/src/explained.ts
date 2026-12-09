import type { ExplainedViolation, PolicyLine, ToolUse } from '@csp-explained/core';
import type { Translate } from '@csp-explained/core/i18n';
import { captionOf, docMarkdown, docText, type Block, type Doc } from './doc.ts';
import type { Io } from './io.ts';
import { terminalText } from './site.ts';
import type { Tone } from './view.ts';

/** What `violations` says about each thing blocked, from the console or from reports, and how it writes it. */

export const VIOLATION_FORMATS = ['text', 'json', 'markdown'] as const;
export type ViolationFormat = (typeof VIOLATION_FORMATS)[number];

/**
 * The format's version, apart from `check`'s. The JSON is an interface: renaming or removing a field, or changing what
 * one means, is a breaking change of the CLI and a new version here. Adding a field isn't.
 */
export const VIOLATIONS_JSON_VERSION = 1;

/** Where the explanation comes from: a few are worded for one or the other. */
export interface ItemContext {
  source: 'console' | 'reports';
  /** An address no tool uses, outside the site's domain (reports). */
  unknown?: boolean;
  /** Blocked until then only: a newer policy allows it (reports). */
  until?: string;
}

/** One thing that was blocked: its name, and what it means, a block each. */
export interface Item {
  explained: ExplainedViolation;
  /** "A script from static.hotjar.com". */
  what: string;
  body: Block[];
  tone: Tone;
  /** From the site: something to change. An extension or another site's frame isn't. */
  site: boolean;
}

export const listOf = (t: Translate, items: string[]) => new Intl.ListFormat(t.locale, { type: 'conjunction' }).format(items);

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
function bodyOf(e: ExplainedViolation, t: Translate, { source, unknown = false }: ItemContext): string[] {
  const v = e.violation;
  const reports = source === 'reports';
  switch (e.case) {
    case 'extension':
      return [t(reports ? 'violations.extensionReport' : 'violations.extension', { host: e.host ?? '' })];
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
      return [t(e.fix ? 'violations.hash' : reports ? 'violations.noHashPaper' : 'cli.violations.noHash'), ...fixText(e, t)];
    case 'eval':
      return [
        ...(e.tools.length > 0 ? [t('violations.evalTools', { tools: listOf(t, e.tools.map((u) => `${u.vendor.name} (${u.feature.label})`)) })] : []),
        t('violations.evalBest'),
      ];
    case 'address':
      return [
        ...(e.tools.length > 0
          ? byVendor(e.tools).map((uses) => t('violations.tool', { vendor: uses[0]!.vendor.name, id: uses[0]!.vendor.id, features: listOf(t, uses.map((u) => u.feature.label)) }))
          : [t(unknown ? 'violations.noToolReport' : 'violations.noTool')]),
        ...fixText(e, t),
        ...(e.weaker ? [t('violations.schemeBest')] : []),
      ];
  }
}

/** The rule that blocked or reported it, and how often a message repeated it. */
function statusOf(e: ExplainedViolation, t: Translate, until: string | undefined): string | undefined {
  const v = e.violation;
  const directive = v.directive ?? v.effective ?? '';
  if (!directive || e.case === 'extension' || e.case === 'ancestors') return undefined;
  // Repeats of one message; a group of inline blocks counts its blocks in its name instead.
  const repeats = e.count === 1 ? v.count : 0;
  return [
    t(until ? 'violations.blockedUntil' : v.reportOnly ? 'violations.reported' : 'violations.blocked', { directive, date: until ?? '' }),
    // Said once: the note under a created rule says it already.
    ...(v.directive === 'default-src' && v.effective && !e.fix?.inLines ? [t('violations.fallback', { directive: v.directive, effective: v.effective })] : []),
    ...(repeats > 1 ? [t('violations.seen', { count: repeats })] : []),
  ].join(' ');
}

/** The quicker way after the safe one: what it costs, then the line or the value to add. */
function weakerOf(e: ExplainedViolation, t: Translate): Block[] {
  const w = e.weaker;
  if (!w) return [];
  if (w.ignored) return [{ kind: 'text', text: t('violations.inlineIgnored', { directive: w.directive }) }];
  const add = w.add.join(' ');
  return [
    { kind: 'text', text: t('cli.check.label', { label: `**${t('violations.weaker.show')}**`, text: t(`violations.weaker.risk.${w.risk}`, { add, directive: w.directive }) }) },
    w.line
      ? { kind: 'code', caption: t(`violations.weaker.${w.created ? 'add' : 'replace'}${e.violation.reportOnly ? 'ReportOnly' : ''}`, { directive: w.directive }), code: w.line }
      : { kind: 'text', text: t(w.created ? 'violations.fixAddCreated' : 'violations.fixAdd', { add, directive: w.directive }) },
  ];
}

/**
 * One thing blocked, explained the way the site does: what it is and the rule, what it means, the safe way, then the
 * quicker way. `before` goes under the status line (the reports' counts), `after` after the explanation.
 */
export function itemOf(e: ExplainedViolation, t: Translate, context: ItemContext, { before = [], after = [] }: { before?: Block[]; after?: Block[] } = {}): Item {
  const v = e.violation;
  const site = e.case !== 'extension' && e.case !== 'ancestors';
  const status = statusOf(e, t, context.until);
  const body: Block[] = [
    ...(status ? [{ kind: 'text' as const, text: status }] : []),
    ...before,
    ...bodyOf(e, t, context).map((text): Block => ({ kind: 'text', text })),
    ...after,
    ...(e.fix && !e.fix.inLines && v.reportOnly ? [{ kind: 'text' as const, text: t('violations.reportOnlyFix') }] : []),
    ...weakerOf(e, t),
  ];
  return { explained: e, what: whatOf(e, t), body, tone: !site ? 'good' : v.reportOnly ? 'warn' : 'bad', site };
}

/** The lines to copy, a code block each, and the note under a rule created from default-src. */
export function linesBlocks(lines: PolicyLine[], t: Translate): Block[] {
  const fromDefault = lines.find((l) => l.created && l.directive !== 'style-src-attr');
  return [
    ...lines.map((l): Block => ({ kind: 'code', caption: t(`violations.lines.${l.created ? 'add' : 'replace'}${l.reportOnly ? 'ReportOnly' : ''}`, { directive: l.directive }), code: l.line })),
    ...(fromDefault ? [{ kind: 'text' as const, text: t('violations.createdNote', { directive: fromDefault.directive }) }] : []),
  ];
}

/** A block's words for a script: as in the terminal, a line each. */
export function plainLines(blocks: Block[], t: Translate): string[] {
  const caption = captionOf(t);
  return blocks.flatMap((b) => {
    switch (b.kind) {
      case 'code':
        return [`${caption(terminalText(t, b.caption))} ${b.code}`];
      case 'list':
        return b.items.map((i) => terminalText(t, i));
      case 'item':
        return [terminalText(t, b.title), ...plainLines(b.body, t)];
      case 'part':
        return [terminalText(t, b.title)];
      default:
        return [terminalText(t, b.text)];
    }
  });
}

/** Writes a document in the format asked for (JSON is each input's own). */
export function writeDoc(doc: Doc, format: Exclude<ViolationFormat, 'json'>, io: Io, t: Translate) {
  io.out(format === 'markdown' ? docMarkdown(doc, t) : docText(doc, t, io.colour));
}
