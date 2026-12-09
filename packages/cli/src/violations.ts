import { explainViolations, parse, type ExplainedMessages } from '@csp-explained/core';
import { readReports } from '@csp-explained/core/csp';
import type { Translate } from '@csp-explained/core/i18n';
import type { ContentSource } from './content.ts';
import type { Block, Doc } from './doc.ts';
import { itemOf, linesBlocks, plainLines, VIOLATION_FORMATS, VIOLATIONS_JSON_VERSION, writeDoc, type Item } from './explained.ts';
import { choice, readInput } from './input.ts';
import { EXIT, type Io } from './io.ts';
import { terminalText } from './site.ts';
import { readOwn, readSince, runReports } from './violation-reports.ts';

/** The options of `violations` once read from the command line. */
export interface ViolationsOptions {
  messages?: string;
  file?: string;
  format?: string;
  /** Reports only: domains that are the site's, and the day to read them from. */
  own: string[];
  since?: string;
}

/** The console's messages: each thing blocked, then the lines to copy, then the result. */
export function messagesDoc(explained: ExplainedMessages, t: Translate, version: string): { doc: Doc; items: Item[] } {
  const items = explained.items.map((e) => itemOf(e, t, { source: 'console' }));
  const failing = items.filter((i) => i.site).length;
  const blocks: Block[] = [
    ...items.map((i): Block => ({ kind: 'item', tone: i.tone, title: i.what, body: i.body })),
    ...(explained.lines.length > 0
      ? [{ kind: 'heading' as const, text: t('violations.lines.title') }, { kind: 'text' as const, text: t('violations.lines.intro') }, ...linesBlocks(explained.lines, t)]
      : []),
  ];
  return {
    items,
    doc: {
      title: t('cli.violations.title'),
      blocks,
      result: failing === 0 ? { text: t('cli.violations.result.passed'), tone: 'good' } : { text: t('cli.violations.result.failed', { count: failing }), tone: 'bad' },
      footer: { text: t('cli.violations.footer', { version }), credit: t('cli.credit') },
    },
  };
}

/** For scripts: the data, as the core names it, and the text beside it, as in the terminal. */
export function messagesJson(explained: ExplainedMessages, items: Item[], doc: Doc, t: Translate): string {
  const json = {
    version: VIOLATIONS_JSON_VERSION,
    input: 'console',
    passed: doc.result.tone === 'good',
    language: t.locale,
    items: items.map(({ explained: e, what, body, site }) => ({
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
      what: terminalText(t, what),
      text: plainLines(body, t),
    })),
    lines: explained.lines.map(({ directive, created, reportOnly, line }) => ({ directive, created, reportOnly, line })),
    policies: explained.fixed,
    result: doc.result.text,
  };
  return `${JSON.stringify(json, null, 2)}\n`;
}

/**
 * `csp-explained violations`: explains what the browser blocked, from the console's messages or from violation reports,
 * and gives the exit code.
 */
export async function runViolations(o: ViolationsOptions, io: Io, t: Translate, content: ContentSource, version: string): Promise<number> {
  const format = choice(t, '--format', o.format, VIOLATION_FORMATS, 'text');
  const own = readOwn(t, o.own);
  const since = readSince(t, o.since);
  for (const outcome of [format, own, since]) {
    if ('error' in outcome) {
      io.err(outcome.error);
      return EXIT.usage;
    }
  }
  if (!('ok' in format && 'ok' in own && 'ok' in since)) return EXIT.usage;
  const input = await readInput({ text: o.messages, file: o.file }, io, t, { twice: t('cli.errors.violations.twice'), none: t('cli.errors.violations.none') });
  if ('error' in input) {
    io.err(input.error);
    return EXIT.usage;
  }
  const { vendors } = await content(t.locale);

  const read = readReports(input.ok.text);
  if (read.reports.length > 0) {
    const source = input.ok.source.kind === 'file' ? input.ok.source.path : '-';
    return runReports(read, vendors, { format: format.ok, own: own.ok, since: since.ok, source }, io, t, version);
  }
  // Reading the reports' options without reports would quietly do nothing.
  if (o.own.length > 0 || o.since !== undefined) {
    io.err(t('cli.errors.violations.reportsOnly'));
    return EXIT.usage;
  }

  const explained = explainViolations(input.ok.text, vendors);
  if (explained.items.length === 0) {
    // A policy given by mistake: one rule the browser knows is enough to say so.
    const policy = parse(input.ok.text).policies.some((p) => p.directives.some((d) => d.known));
    io.err(t(policy ? 'cli.errors.violations.policy' : 'cli.errors.violations.notFound'));
    return EXIT.usage;
  }
  const { doc, items } = messagesDoc(explained, t, version);
  if (format.ok === 'json') io.out(messagesJson(explained, items, doc, t));
  else writeDoc(doc, format.ok, io, t);
  return doc.result.tone === 'good' ? EXIT.ok : EXIT.failed;
}
