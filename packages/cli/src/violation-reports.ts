import { explainReports, NOISE_KINDS, type ExplainedReports, type Readiness, type ReportGroup, type ReportPolicy } from '@csp-explained/core';
import type { Vendor } from '@csp-explained/core/catalogue';
import type { ReadReports } from '@csp-explained/core/csp';
import type { Translate } from '@csp-explained/core/i18n';
import { resultsJson, whatText } from '@csp-explained/core/reports';
import type { Block, Doc } from './doc.ts';
import type { Outcome } from './input.ts';
import { EXIT, type Io } from './io.ts';
import type { Tone } from './view.ts';
import { itemOf, linesBlocks, listOf, VIOLATIONS_JSON_VERSION, writeDoc, type ViolationFormat } from './explained.ts';

/** Pages listed under a problem before "and N more", as on the site's saved copy. */
const PAGES_SHOWN = 8;

/** Why a problem ranks where it does, when something sets it apart (as the site says it). */
const TELLING = new Set(['unknown', 'unknownWide', 'sensitive', 'new', 'stopped']);

const LEVEL_TONE: Record<string, Tone> = { high: 'bad', medium: 'warn', low: 'warn' };

export interface ReportsRun {
  format: ViolationFormat;
  own: ReadonlySet<string>;
  since?: number;
  /** The file read, or `-` for text and piped input. */
  source: string;
}

/** `--own`: domains that are the site's, as `cdn-shop.net` (an address is taken for its domain). */
export function readOwn(t: Translate, values: string[]): Outcome<Set<string>> {
  const own = new Set<string>();
  for (const value of values) {
    let domain = value.trim().toLowerCase().replace(/\.$/, '');
    if (domain.includes('://')) {
      try {
        domain = new URL(domain).hostname;
      } catch {
        // Said below.
      }
    }
    if (!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/.test(domain)) return { error: t('cli.errors.violations.own', { value }) };
    own.add(domain);
  }
  return { ok: own };
}

/** `--since`: a day, `2026-11-13`, from its first moment where the command runs. */
export function readSince(t: Translate, value: string | undefined): Outcome<number | undefined> {
  if (value === undefined) return { ok: undefined };
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const day = new Date(y, mo - 1, d);
    if (day.getFullYear() === y && day.getMonth() === mo - 1 && day.getDate() === d) return { ok: day.getTime() };
  }
  return { error: t('cli.errors.violations.since', { value }) };
}

/** A day as people read it ("Nov 13, 2026"), where the command runs. */
const dayName = (t: Translate, time: number) => new Intl.DateTimeFormat(t.locale, { dateStyle: 'medium' }).format(time);

/** "Can you enforce it?", for a report-only policy, as the site says it. */
function enforceBlocks(ready: Readiness, n: number | undefined, t: Translate): Block[] {
  const days = ready.days === undefined ? '' : ready.days < 1 ? t('reportsReader.enforce.lessThanDay') : t('reportsReader.enforce.days', { count: Math.round(ready.days) });
  const rest = ready.blocking - ready.inLines;
  const title: Block = { kind: 'heading', text: n === undefined ? t('reportsReader.enforce.title') : t('reportsReader.enforce.titleN', { n }) };
  const sentence = (...parts: (string | false)[]) => parts.filter(Boolean).join(' ');
  switch (ready.verdict) {
    case 'not-yet':
      return [
        title,
        {
          kind: 'text',
          text: sentence(
            t('reportsReader.enforce.notYet', { count: ready.blocking }),
            ready.inLines > 0 && (ready.inLines === ready.blocking ? t('reportsReader.enforce.allInLines') : t('reportsReader.enforce.inLines', { count: ready.inLines })),
            rest > 0 && t('reportsReader.enforce.needsWork', { count: rest }),
          ),
        },
        { kind: 'text', text: t('reportsReader.enforce.notYetNext') },
      ];
    case 'too-soon':
      return [
        title,
        {
          kind: 'text',
          text: sentence(t('reportsReader.enforce.tooSoon'), ready.days === undefined ? t('reportsReader.enforce.tooSoonUndated') : t('reportsReader.enforce.tooSoonDays', { days })),
        },
      ];
    case 'ready':
      return [
        title,
        { kind: 'text', text: sentence(t('reportsReader.enforce.ready', { days }), ready.noise > 0 && t('reportsReader.enforce.readyNoise', { count: ready.noise })) },
        { kind: 'list', items: (['header', 'unseen', 'next'] as const).map((step) => t(`reportsReader.enforce.readySteps.${step}`)) },
      ];
  }
}

/** How many reports, from which pages and browsers, and when; then the pages themselves. */
function statsBlocks(g: ReportGroup, several: boolean, t: Translate): Block[] {
  const stats = [
    t('reportsReader.stats.reports', { count: g.reports }),
    ...(g.pages.length === 1 ? [t('reportsReader.stats.onePage', { page: g.pages[0]!.page })] : []),
    ...(g.pages.length > 1 ? [t('reportsReader.stats.pages', { count: g.pages.length })] : []),
    ...(g.browsers.length > 0 ? [t('reportsReader.stats.browsers', { browsers: listOf(t, g.browsers) })] : []),
    ...(several ? [t('reportsReader.stats.policy', { n: g.policy + 1 })] : []),
  ].join(' ');
  const when =
    g.first === undefined || g.last === undefined
      ? ''
      : dayName(t, g.first) === dayName(t, g.last)
        ? ` ${t('reportsReader.stats.seenOnce', { date: dayName(t, g.first) })}`
        : ` ${t('reportsReader.stats.seen', { first: dayName(t, g.first), last: dayName(t, g.last) })}`;
  const shown = g.pages.slice(0, PAGES_SHOWN);
  const pages = listOf(t, [
    ...shown.map((p) => t('reportsReader.stats.pageItem', { page: `\`${p.page}\``, count: p.reports })),
    ...(g.pages.length > shown.length ? [t('reportsReader.stats.more', { count: g.pages.length - shown.length })] : []),
  ]);
  return [
    { kind: 'text', text: `${stats}${t('reportsReader.stats.end')}${when}` },
    ...(g.pages.length > 1 ? [{ kind: 'text' as const, text: t('reportsReader.save.document.pages', { pages }) }] : []),
  ];
}

/** What the reports quoted of the blocked code, and the scripts that asked for it; or how to get them next time. */
function quotesBlocks(g: ReportGroup, t: Translate): Block[] {
  const item = (text: string, count: number) => t('reportsReader.stats.pageItem', { page: `\`${text}\``, count });
  return [
    ...(g.samples
      ? [
          { kind: 'text' as const, text: t('reportsReader.quotes.samples') },
          { kind: 'list' as const, items: g.samples.map((s) => item(s.text, s.reports)) },
          { kind: 'text' as const, text: t('reportsReader.quotes.note') },
        ]
      : []),
    ...(g.sources ? [{ kind: 'text' as const, text: t('reportsReader.quotes.sources') }, { kind: 'list' as const, items: g.sources.map((s) => item(s.file, s.reports)) }] : []),
    ...(!g.samples && !g.sources && g.sampleRule ? [{ kind: 'text' as const, text: t('reportsReader.quotes.none', { directive: g.sampleRule }) }] : []),
  ];
}

/** Why it ranks here, when something sets it apart. */
function riskBlocks(g: ReportGroup, t: Translate): Block[] {
  const reasons = (g.risk?.reasons ?? [])
    .filter((r) => TELLING.has(r.kind))
    .map((r) =>
      r.kind === 'sensitive'
        ? t('reportsReader.risk.sensitive', { page: r.page })
        : r.kind === 'unknownWide'
          ? t('reportsReader.risk.unknownWide', { count: r.pages })
          : r.kind === 'new' || r.kind === 'stopped'
            ? t(`reportsReader.risk.${r.kind}`, { date: dayName(t, r.since) })
            : t(`reportsReader.risk.${r.kind}`),
    );
  return reasons.length > 0 ? [{ kind: 'text', text: t('reportsReader.risk.why', { reasons: listOf(t, reasons) }) }] : [];
}

/** "What to change in the policy sent from Nov 14, 2026", as the site says it. */
function linesTitle(t: Translate, p: ReportPolicy, n: number | undefined): string {
  if (p.first === undefined) return n ? t('reportsReader.linesFor', { n }) : t('violations.lines.title');
  const date = dayName(t, p.first);
  return n ? t('reportsReader.linesForFrom', { n, date }) : t('reportsReader.linesFrom', { date });
}

/** The reports read together: the verdict on enforcing, each problem riskiest first, the lines, what is set apart. */
export function reportsDoc(r: ExplainedReports, t: Translate, { since }: Pick<ReportsRun, 'since'>, version: string): Doc {
  const several = r.policies.filter((p) => p.replacedBy === undefined).length > 1;
  const levels = [...(['high', 'medium', 'low'] as const).map((level) => [level, r.groups.filter((g) => g.risk?.level === level).length] as const), ['fixed', r.allowed.length] as const].filter(
    ([, n]) => n > 0,
  );
  const noiseReports = r.noise.reduce((n, g) => n + g.reports, 0);

  const problem = (g: ReportGroup, fixed: boolean): Block => {
    const until = fixed && r.policies[g.policy]?.first !== undefined ? dayName(t, r.policies[g.policy]!.first!) : undefined;
    const level = g.risk?.level ?? 'low';
    const item = itemOf(
      g.explained,
      t,
      { source: 'reports', ...(g.unknown && { unknown: true }), ...(until && { until }) },
      {
        before: [...(fixed ? [{ kind: 'text' as const, text: t('reportsReader.fixedIntro', { date: until ?? '' }) }] : riskBlocks(g, t)), ...statsBlocks(g, several, t), ...quotesBlocks(g, t)],
        after: g.unknown
          ? [
              { kind: 'text', text: t('reportsReader.unknown', { host: g.explained.host ?? '' }) },
              ...(g.site ? [{ kind: 'text' as const, text: t('cli.violations.ownHint', { site: g.site }) }] : []),
            ]
          : [],
      },
    );
    const label = fixed ? t('reportsReader.fixed') : t(`reportsReader.risk.level.${level}`);
    return { kind: 'item', tone: fixed ? 'good' : LEVEL_TONE[level]!, title: t('cli.check.label', { label, text: item.what }), body: item.body };
  };

  const header: string[] = [
    ...(r.period ? [t('reportsReader.period', { range: new Intl.DateTimeFormat(t.locale, { dateStyle: 'medium' }).formatRange(r.period.from, r.period.to) })] : []),
    ...(since !== undefined
      ? [
          r.total === 0 ? t('reportsReader.since.none') : t('reportsReader.since.announce', { count: r.total, date: dayName(t, since) }),
          ...(r.before > 0 ? [t('reportsReader.since.left', { count: r.before })] : []),
          ...(r.undated > 0 ? [t('reportsReader.since.undated', { count: r.undated })] : []),
        ]
      : []),
    ...(r.skipped > 0 ? [t('reportsReader.skipped', { count: r.skipped })] : []),
    ...(r.policies.some((p) => p.guessed) ? [t('reportsReader.guessed')] : []),
  ];

  const blocks: Block[] = [
    ...(header.length > 0 ? [{ kind: 'text' as const, text: header.join(' ') }] : []),
    ...(levels.length > 0 ? [{ kind: 'text' as const, text: `${t('reportsReader.summaryLead')} ${listOf(t, levels.map(([level, count]) => t(`reportsReader.levels.${level}`, { count })))}.` }] : []),
    ...(r.noise.length > 0 ? [{ kind: 'text' as const, text: t('reportsReader.noiseLead', { count: noiseReports }) }] : []),
    ...r.readiness.flatMap((ready) => enforceBlocks(ready, r.policies.length > 1 ? ready.policy + 1 : undefined, t)),
    ...(r.groups.length + r.allowed.length > 0
      ? [{ kind: 'heading' as const, text: t('reportsReader.problems', { count: r.groups.length + r.allowed.length }) }, ...r.groups.map((g) => problem(g, false)), ...r.allowed.map((g) => problem(g, true))]
      : []),
    ...r.policies.flatMap((p, i): Block[] => {
      if (p.replacedBy !== undefined) return [];
      const lines = r.lines.filter((l) => l.policy === p.text && l.reportOnly === p.reportOnly);
      if (lines.length === 0) return [];
      return [{ kind: 'heading', text: linesTitle(t, p, several ? i + 1 : undefined) }, { kind: 'text', text: t('reportsReader.linesIntro') }, ...linesBlocks(lines, t)];
    }),
    ...(r.names.length > 0
      ? [
          { kind: 'heading' as const, text: t('reportsReader.names.title') },
          { kind: 'text' as const, text: t('reportsReader.names.text', { names: r.names.map((n) => `\`${n.name}\``).join(', ') }) },
        ]
      : []),
    ...(r.noise.length > 0
      ? [
          { kind: 'heading' as const, text: t('reportsReader.noiseTitle', { count: noiseReports }) },
          {
            kind: 'list' as const,
            items: NOISE_KINDS.flatMap((kind) => {
              const groups = r.noise.filter((g) => g.noise === kind);
              if (groups.length === 0) return [];
              const what = listOf(t, groups.map((g) => (g.explained.case === 'extension' ? (g.explained.host ?? '') : whatText(t, g))));
              const count = t('reportsReader.stats.reports', { count: groups.reduce((n, g) => n + g.reports, 0) });
              return [t('cli.check.label', { label: `**${t(`reportsReader.noise.${kind}.name`)}** (${count})`, text: `${what}.` })];
            }),
          },
        ]
      : []),
  ];

  return {
    title: t('reportsReader.title', { count: r.total }),
    blocks,
    result:
      r.groups.length === 0
        ? { text: t('cli.violations.result.reports.passed'), tone: 'good' }
        : { text: t('cli.violations.result.reports.failed', { count: r.groups.length }), tone: 'bad' },
    footer: { text: t('cli.violations.footer', { version }), credit: t('cli.credit') },
  };
}

/** For scripts: the reports reader's own export (the core's), with whether it passed and in which language. */
function reportsJson(r: ExplainedReports, t: Translate, run: ReportsRun, doc: Doc): string {
  const results = JSON.parse(resultsJson(r, t, { source: run.source, date: new Date(), ...(run.since !== undefined && { since: run.since }), pages: true, samples: true, policies: true, own: [...run.own] })) as object;
  return `${JSON.stringify({ version: VIOLATIONS_JSON_VERSION, input: 'reports', passed: r.groups.length === 0, language: t.locale, ...results, result: doc.result.text }, null, 2)}\n`;
}

/** Violation reports: explained, written, and the exit code (problems from the site fail; the rest doesn't). */
export function runReports(read: ReadReports, vendors: Vendor[], run: ReportsRun, io: Io, t: Translate, version: string): number {
  const r = explainReports(read, vendors, { own: run.own, ...(run.since !== undefined && { since: run.since }) });
  const doc = reportsDoc(r, t, run, version);
  if (run.format === 'json') io.out(reportsJson(r, t, run, doc));
  else writeDoc(doc, run.format, io, t);
  return r.groups.length === 0 ? EXIT.ok : EXIT.failed;
}
