import {
  analyze,
  baselinePolicy,
  buildPolicy,
  customContribution,
  DEFAULT_ORIGIN,
  groupPlaced,
  isHashable,
  NONCE_PLACEHOLDER,
  placedOutcome,
  SITE_NEEDS,
  siteContribution,
  siteHashesOf,
  selectionsOf,
  vendorContribution,
  type BaselineMode,
  type BuiltPolicy,
  type Contribution,
  type Contributor,
  type PlacedOutcome,
  type PlacedRequirement,
  type SecurityFinding,
  type SiteHashes,
  type SiteNeed,
} from '@csp-explained/core';
import { join, resolve } from 'node:path';
import { classify, distinctIssues, hashFits, hashInlineCode, issueLevel, parse, type Audience, type InlineHash, type LeftOut, type ParseIssue } from '@csp-explained/core/csp';
import type { Translate } from '@csp-explained/core/i18n';
import { deploySnippet, findingText, headersBesideMeta, issueText, riskText, TARGETS, type Target } from '@csp-explained/core/reports';
import { AUDIENCES, FAIL_LEVELS, noPolicyText, readOrigin, readPolicy, type FailOn } from './check.ts';
import { findingItem } from './compare.ts';
import type { OwnTool } from './config.ts';
import type { ContentSource } from './content.ts';
import { docMarkdown, docText, type Block, type Doc } from './doc.ts';
import { choice, pageOrigin, readFile, type Outcome, type Source } from './input.ts';
import { EXIT, type Io } from './io.ts';
import { partsOf } from './parts.ts';
import { pickTools, readOwnTools, toolErrorText } from './selection.ts';
import { shownFindings, type Tone } from './view.ts';

export const BUILD_FORMATS = ['text', 'json', 'markdown'] as const;
/** The JSON's version: see `JSON_VERSION` in json.ts for what changes it. */
export const BUILD_JSON_VERSION = 1;
export const STARTS = ['allowlist', 'nonce'] as const satisfies readonly BaselineMode[];
const NEEDS = Object.keys(SITE_NEEDS) as SiteNeed[];

/** The options of `build` once read, from the command line and the config file. */
export interface BuildOptions {
  /** A policy to build on, typed on the command line. */
  policy?: string;
  file?: string;
  url?: string;
  start?: string;
  olderBrowsers: boolean;
  need: string[];
  hash: string[];
  html: string[];
  tool: string[];
  /** The config file's `ownTools`. */
  ownTools: OwnTool[];
  origin?: string;
  failOn?: string;
  audience?: string;
  format?: string;
  deploy?: string;
}

/** Where the policy started from: one of the two starting policies, or the one given. */
type Start = { kind: BaselineMode; olderBrowsers: boolean } | { kind: 'policy'; source: Source };

/** `--need inline-styles,data-images`, once or repeated. */
function readNeeds(t: Translate, given: string[]): Outcome<SiteNeed[]> {
  const needs: SiteNeed[] = [];
  for (const need of given.flatMap((g) => g.split(',')).map((n) => n.trim()).filter(Boolean)) {
    if (!(NEEDS as string[]).includes(need)) return { error: t('cli.errors.choice', { option: '--need', value: need, choices: NEEDS.join(', ') }) };
    if (!needs.includes(need as SiteNeed)) needs.push(need as SiteNeed);
  }
  return { ok: needs };
}

/** `--hash inline-scripts=sha256-…`: a hash as the browser's console gives it, with or without its quotes. */
function readHashes(t: Translate, given: string[]): Outcome<SiteHashes> {
  const hashes: SiteHashes = {};
  const hashable = NEEDS.filter(isHashable);
  for (const spec of given) {
    const at = spec.indexOf('=');
    const need = (at === -1 ? '' : spec.slice(0, at)).trim();
    const value = spec.slice(at + 1).trim().replace(/^'(.*)'$/, '$1');
    if (!(hashable as string[]).includes(need)) return { error: t('cli.errors.build.hashNeed', { spec, needs: hashable.join(', ') }) };
    const source = `'${value}'`;
    if (classify(source, { start: 0, end: source.length }).kind !== 'hash') return { error: t('cli.errors.build.hash', { spec }) };
    if (!hashFits(source)) return { error: t('cli.errors.build.hashLength', { spec }) };
    const list = (hashes[need as keyof SiteHashes] ??= []);
    if (!list.includes(source)) list.push(source);
  }
  return { ok: hashes };
}

/** What an HTML file, or a folder of them, gave: its hashes, and what it holds that gets none. */
interface HtmlRead {
  /** As given: a file, or a folder. */
  file: string;
  /** In a folder: how many pages were read. */
  pages?: number;
  /** Each hash once, even when several pages have the same code. */
  hashes: InlineHash[];
  /** How many pieces of code were left out, by why. */
  left: Partial<Record<LeftOut, number>>;
  /** A `<script src>` gave the hashes of its integrity attribute. */
  integrity: boolean;
}

/** The pages of a built site: HTML files, outside dependencies and hidden folders. */
const isPage = (path: string) => /\.html?$/i.test(path) && !path.split(/[\\/]/).some((part) => part === 'node_modules' || part.startsWith('.'));

async function readHtml(t: Translate, io: Io, given: string[]): Promise<Outcome<HtmlRead[]>> {
  const read: HtmlRead[] = [];
  for (const path of given) {
    const inFolder = io.listFiles(resolve(io.cwd, path));
    const files = inFolder ? inFolder.filter(isPage).sort().map((f) => join(path, f)) : [path];
    if (inFolder && files.length === 0) return { error: t('cli.errors.build.noPages', { folder: path }) };
    const out: HtmlRead = { file: path, ...(inFolder && { pages: files.length }), hashes: [], left: {}, integrity: false };
    for (const file of files) {
      const text = readFile(file, io, t);
      if ('error' in text) return text;
      const { hashed, left } = await hashInlineCode(text.ok.text);
      // Text without tags would be hashed as a whole: a script file, or a policy given by mistake.
      if (left.some((l) => l.reason === 'untagged')) return { error: t('cli.errors.build.notHtml', { file }) };
      for (const { reason } of left) out.left[reason] = (out.left[reason] ?? 0) + 1;
      for (const { hash } of hashed) if (!out.hashes.some((h) => h.kind === hash.kind && h.source === hash.source)) out.hashes.push(hash);
      out.integrity ||= hashed.some((h) => h.block.integrity);
    }
    read.push(out);
  }
  return { ok: read };
}

/** What became of a requirement, in words. */
function outcomeText(t: Translate, outcome: PlacedOutcome): string {
  if (outcome.kind === 'added') return t('build.outcome.added', { directive: outcome.directive });
  if (outcome.kind === 'allowed') return t('build.outcome.allowed', { source: outcome.source });
  return t(`build.outcome.${outcome.kind}`);
}

/** Why a requirement is there, in everyone's words: the site's question, the tool's documentation, or who added it. */
function reasonText(t: Translate, p: PlacedRequirement): string {
  if (p.by.kind === 'site') return t(`build.site.needs.${p.result.requirement.reason}.label`);
  if (p.by.kind === 'custom') return t('build.own.reason', { name: p.by.label });
  return p.result.requirement.reason;
}

const OUTCOME_TONE: Record<PlacedOutcome['kind'], Tone> = { added: 'good', allowed: 'good', unrestricted: 'good', 'needs-nonce': 'warn', 'needs-hash': 'warn', blocked: 'bad' };
const RANK: Tone[] = ['good', 'warn', 'bad'];
const worst = (tones: Tone[]): Tone => tones.reduce((a, b) => (RANK.indexOf(b) > RANK.indexOf(a) ? b : a), 'good');

/** Everyone who asked for something, in the order they came, with what they asked for. */
function byContributor(built: BuiltPolicy): { by: Contributor; placed: PlacedRequirement[] }[] {
  const out: { by: Contributor; placed: PlacedRequirement[] }[] = [];
  for (const p of built.requirements) {
    const entry = out.find((e) => e.by.kind === p.by.kind && e.by.id === p.by.id);
    if (entry) entry.placed.push(p);
    else out.push({ by: p.by, placed: [p] });
  }
  return out;
}

const code = (text: string) => `\`${text}\``;

/** One contributor: a mark for the worst of its outcomes, then a line per kind of content and outcome. */
function contributorItem(t: Translate, by: Contributor, placed: PlacedRequirement[], audience: Audience): Block {
  const groups = groupPlaced(placed);
  const tone = worst(groups.map((g) => OUTCOME_TONE[g.outcome.kind]));
  const items = groups.map((g) => {
    const label = `${t(`resources.${g.type}`)} ${g.sources.map(code).join(' ')}`;
    const why = audience === 'simple' ? [...new Set(g.placed.map((p) => reasonText(t, p)))].join(' ') : outcomeText(t, g.outcome);
    return t('cli.check.label', { label, text: why });
  });
  return { kind: 'item', tone, title: by.label, body: [{ kind: 'list', items }] };
}

/** What fails, for `--fail-on`: what can't be allowed, and the findings the additions bring at that level or above. */
export function buildFailures(built: BuiltPolicy, failOn: FailOn) {
  if (failOn === 'never') return { blocked: [], introduced: [] };
  const rank = FAIL_LEVELS.indexOf(failOn);
  return {
    blocked: built.requirements.filter((p) => placedOutcome(p).kind === 'blocked'),
    introduced: built.introducedFindings.filter((f) => f.level !== 'info' && FAIL_LEVELS.indexOf(f.level) <= rank),
  };
}

function resultOf(t: Translate, failing: ReturnType<typeof buildFailures>, failOn: FailOn): Doc['result'] {
  if (failOn === 'never') return { text: t('cli.result.never'), tone: 'never' };
  const level = t(`report.security.level.${failOn}`).toLowerCase();
  const names = [...new Set(failing.blocked.map((p) => p.by.label))];
  const reasons = [
    ...(failing.blocked.length > 0 ? [t('cli.build.result.blocked', { count: failing.blocked.length, tools: names.join(', ') })] : []),
    ...(failing.introduced.length > 0 ? [t('cli.build.result.introduced', { count: failing.introduced.length, level })] : []),
  ];
  if (reasons.length === 0) return { text: t('cli.build.result.passed', { level }), tone: 'good' };
  return { text: t('cli.result.failed', { reasons: new Intl.ListFormat(t.locale, { type: 'conjunction' }).format(reasons) }), tone: 'bad' };
}

/** What `build` says about the policy it wrote: in text, on stderr beside the policy; in Markdown, after it. */
interface Built {
  built: BuiltPolicy;
  start: Start;
  /** Notes on what was read: a configuration's part, a page, the HTML files. */
  notes: string[];
  /** Tools whose documentation doesn't say everything they need. */
  partial: string[];
  /** What goes where `--deploy` says, when given. */
  deploy?: { target: Target; snippet: string; headers: string };
  /** Mistakes in how the policy is written, kept from the one built on (a typo in a directive's name), as `check` says them. */
  issues: { issue: ParseIssue; text: string }[];
}

/** Findings this voice lists, with those the additions brought marked by `fails` when they fail. */
function findingBlocks(t: Translate, b: Built, audience: Audience, failing: ReturnType<typeof buildFailures>): Block[] {
  const introduced = shownFindings(b.built.introducedFindings, audience);
  const blocks: Block[] = [{ kind: 'heading', text: t('cli.build.findings') }];
  if (introduced.length === 0) blocks.push({ kind: 'text', text: t('cli.build.noFindings') });
  else blocks.push(...introduced.map((f) => findingItem(t, f, audience, failing.introduced.includes(f) ? 'bad' : 'warn', false)));
  const before = shownFindings(b.built.findings, audience).length - introduced.length;
  if (before > 0) blocks.push({ kind: 'text', text: t('cli.build.remaining', { count: before }) });
  return blocks;
}

/** Everything `build` says. The policy itself (or what `--deploy` writes) comes first in Markdown only. */
export function buildDoc(b: Built, t: Translate, audience: Audience, failOn: FailOn, version: string, withPolicy: boolean): Doc {
  const { built } = b;
  const failing = buildFailures(built, failOn);
  const blocks: Block[] = [];
  if (withPolicy) {
    if (b.deploy) {
      blocks.push({ kind: 'code', caption: t(`report.developer.targetCaptions.${b.deploy.target}`), code: b.deploy.snippet });
      if (b.deploy.headers) blocks.push({ kind: 'code', caption: t('report.developer.metaHeaders'), code: b.deploy.headers });
    } else blocks.push({ kind: 'code', caption: t('cli.build.policy'), code: built.text });
  } else if (b.deploy?.headers) blocks.push({ kind: 'code', caption: t('report.developer.metaHeaders'), code: b.deploy.headers });
  blocks.push(...b.notes.map((text): Block => ({ kind: 'text', text })));
  if (b.issues.length > 0) {
    const level = t('issues.level.check');
    blocks.push({ kind: 'heading', text: t('issues.title') }, ...b.issues.map(({ text }): Block => ({ kind: 'item', tone: 'warn', title: t('cli.check.label', { label: level, text }), body: [] })));
  }

  const contributors = byContributor(built);
  blocks.push({ kind: 'heading', text: t('cli.build.added') });
  if (contributors.length === 0) blocks.push({ kind: 'text', text: t('cli.build.nothingAsked') });
  else blocks.push(...contributors.map(({ by, placed }) => contributorItem(t, by, placed, audience)));

  if (built.text.includes(NONCE_PLACEHOLDER)) blocks.push({ kind: 'heading', text: t('build.review.nonceTitle') }, { kind: 'text', text: t('build.review.nonce', { placeholder: NONCE_PLACEHOLDER }) });
  if (b.partial.length > 0) {
    const tools = new Intl.ListFormat(t.locale, { type: 'conjunction' }).format(b.partial);
    blocks.push({ kind: 'heading', text: t('build.review.partialTitle') }, { kind: 'text', text: t('build.review.partial', { tools }) });
  }
  blocks.push(...findingBlocks(t, b, audience, failing));
  // Report-only first, as on the site: what would be blocked shows in the console before anything is.
  if (!built.policy?.reportOnly) blocks.push({ kind: 'heading', text: t('cli.build.live') }, { kind: 'text', text: t('build.review.reportOnly') });
  return { title: t('cli.build.title'), blocks, result: resultOf(t, failing, failOn), footer: { text: t('cli.build.footer', { version }), credit: t('report.security.attribution') } };
}

const sourceJson = (source: Source) =>
  source.kind === 'url' ? { kind: 'url', url: source.url, final: source.final, status: source.status } : source.kind === 'file' ? { kind: 'file', path: source.path } : { kind: source.kind };

/** For scripts: the policy, who asked for each value and what became of it, the findings, with the text beside them. */
export function buildJson(b: Built, t: Translate, audience: Audience, failOn: FailOn, origin: string, html: HtmlRead[]): string {
  const { built } = b;
  const failing = buildFailures(built, failOn);
  const finding = (f: SecurityFinding) => ({
    id: f.id,
    level: f.level,
    directive: f.directive,
    ...(f.value !== undefined && { value: f.value }),
    new: built.introducedFindings.includes(f),
    fails: failing.introduced.includes(f),
    text: audience === 'simple' ? riskText(t, f, 'simple') : findingText(t, f),
  });
  const json = {
    version: BUILD_JSON_VERSION,
    passed: failing.blocked.length === 0 && failing.introduced.length === 0,
    failOn,
    language: t.locale,
    audience,
    origin,
    start: b.start.kind === 'policy' ? { kind: 'policy', source: sourceJson(b.start.source) } : b.start,
    policy: built.text,
    ...(b.deploy && { deploy: { target: b.deploy.target, snippet: b.deploy.snippet, ...(b.deploy.headers && { headers: b.deploy.headers }) } }),
    changes: built.changes.map((c) => ({ directive: c.directive, added: c.added, ...(c.removedNone && { removedNone: true }) })),
    requirements: built.requirements.map((p) => ({
      by: { kind: p.by.kind, id: p.by.id, name: p.by.label },
      type: p.result.requirement.type,
      source: p.result.requirement.source,
      outcome: placedOutcome(p),
      text: outcomeText(t, placedOutcome(p)),
      reason: reasonText(t, p),
    })),
    issues: b.issues.map(({ issue, text }) => ({ code: issue.code, level: issueLevel(issue), directive: issue.directive ?? null, value: issue.value ?? null, text })),
    findings: built.findings.map(finding),
    html: html.map((h) => ({ file: h.file, ...(h.pages !== undefined && { pages: h.pages }), hashes: h.hashes, left: h.left })),
    notes: b.notes,
    partial: b.partial,
  };
  return `${JSON.stringify(json, null, 2)}\n`;
}

/** What the HTML files gave, as notes: how many hashes, and what was left out and why. */
function htmlNotes(t: Translate, read: HtmlRead[]): string[] {
  return read.flatMap((h) => [
    h.hashes.length === 0
      ? t('cli.build.html.none', { file: h.file })
      : h.pages === undefined
        ? t('cli.build.html.hashes', { file: h.file, count: h.hashes.length })
        : t('cli.build.html.folder', { folder: h.file, count: h.hashes.length, pages: t('cli.build.html.pages', { count: h.pages }) }),
    ...(Object.keys(h.left) as LeftOut[]).map((reason) => t(`hashes.skipped.${reason}`)),
    ...(h.integrity ? [t('hashes.external')] : []),
  ]);
}

/**
 * The policy to build on, when one was given: a policy, headers, HTML, a page, or a configuration with one part. What
 * is piped in is read only when asked for with `-`: building from a start needs no input, and a program that starts
 * the command may leave its input open without ever writing to it, which would keep it waiting.
 */
async function readBase(o: BuildOptions, io: Io, t: Translate): Promise<Outcome<{ text: string; source: Source; notes: string[] } | undefined>> {
  if (o.policy === undefined && o.file === undefined && o.url === undefined) return { ok: undefined };
  if (o.start !== undefined || o.olderBrowsers) return { error: t('cli.errors.build.twoStarts') };
  // What is noticed about a page goes with the other notes, before what each one needs.
  const pageNotes: string[] = [];
  let read: Outcome<{ text: string; source: Source }>;
  if (o.policy === '-') {
    if (o.file !== undefined || o.url !== undefined) return { error: t('cli.errors.twoPolicies') };
    const piped = await io.stdin();
    if (piped === undefined || piped.trim() === '') return { error: t('cli.errors.build.stdin') };
    read = { ok: { text: piped, source: { kind: 'stdin' } } };
  } else read = await readPolicy({ text: o.policy, file: o.file, url: o.url }, { ...io, err: (text) => void pageNotes.push(...text.trimEnd().split('\n')) }, t, '');
  if ('error' in read) return read;
  const { text, source } = read.ok;
  const parts = partsOf(text, source.kind === 'file' ? source.path : source.kind === 'stdin' ? '-' : undefined, t);
  if ('error' in parts) return parts;
  const { config } = parts.ok;
  if (parts.ok.parts.length > 1) {
    return { error: t('cli.errors.build.parts', { file: source.kind === 'file' ? source.path : '-', parts: parts.ok.parts.map((p) => `\n  ${p.title}`).join('') }) };
  }
  const part = parts.ok.parts[0]!;
  return { ok: { text: part.text, source, notes: [...pageNotes, ...(config ? [config.title, ...config.notes, ...(part.title ? [part.title] : []), ...part.notes] : [])] } };
}

/** `csp-explained build`: writes the policy for your site and tools, and gives the exit code. */
export async function runBuild(o: BuildOptions, io: Io, t: Translate, content: ContentSource, version: string): Promise<number> {
  const failOn = choice(t, '--fail-on', o.failOn, FAIL_LEVELS, 'high');
  const audience = choice(t, '--audience', o.audience, AUDIENCES, 'developer');
  const format = choice(t, '--format', o.format, BUILD_FORMATS, 'text');
  const start = choice(t, '--start', o.start, STARTS, 'allowlist');
  const deploy = o.deploy === undefined ? { ok: undefined } : choice<Target>(t, '--deploy', o.deploy, TARGETS, 'nginx');
  const origin = o.origin === undefined ? undefined : readOrigin(t, o.origin);
  const needs = readNeeds(t, o.need);
  const hashes = readHashes(t, o.hash);
  const own = readOwnTools(t, o.ownTools);
  for (const outcome of [failOn, audience, format, start, deploy, needs, hashes, own, ...(origin ? [origin] : [])]) {
    if ('error' in outcome) {
      io.err(outcome.error);
      return EXIT.usage;
    }
  }
  if (!('ok' in failOn && 'ok' in audience && 'ok' in format && 'ok' in start && 'ok' in deploy && 'ok' in needs && 'ok' in hashes && 'ok' in own) || (origin && 'error' in origin)) return EXIT.usage;
  // The fallback is for the nonce's 'strict-dynamic': a policy of addresses has none to fall back from.
  if (o.olderBrowsers && start.ok !== 'nonce') {
    io.err(t('cli.errors.build.olderBrowsers'));
    return EXIT.usage;
  }

  const { vendors } = await content(t.locale);
  const tools = pickTools(vendors, o.tool);
  if ('error' in tools) {
    io.err(toolErrorText(t, tools.error));
    return EXIT.usage;
  }
  const html = await readHtml(t, io, o.html);
  if ('error' in html) {
    io.err(html.error);
    return EXIT.usage;
  }
  const base = await readBase(o, io, t);
  if ('error' in base) {
    io.err(base.error);
    return EXIT.usage;
  }

  // A page's own address is what 'self' stands for there, unless --origin says otherwise.
  const self = origin?.ok ?? (base.ok && pageOrigin(base.ok.source, undefined)) ?? DEFAULT_ORIGIN;
  const startText = base.ok?.text ?? baselinePolicy(start.ok, o.olderBrowsers);
  // Inline code listed by hash (given, or found in the HTML) is allowed by hash only: its need comes with it.
  const listed = siteHashesOf(html.ok.flatMap((h) => h.hashes), hashes.ok);
  const siteNeeds = [...new Set([...needs.ok, ...(Object.keys(listed) as SiteNeed[])])];
  const selections = selectionsOf(vendors, tools.picked);
  const contributions: Contribution[] = [
    { ...siteContribution(siteNeeds, listed), by: { kind: 'site', id: 'site', label: t('build.site.you') } },
    ...selections.map(vendorContribution),
    ...own.ok.map(customContribution),
  ];
  const built = buildPolicy(startText, contributions, self);
  if (!built.policy) {
    io.err(noPolicyText(t, analyze(startText, [], self)));
    return EXIT.usage;
  }

  const notes = [
    ...(base.ok?.notes ?? []),
    ...(built.otherPolicies > 0 ? [t('build.start.otherPolicies', { count: built.otherPolicies })] : []),
    ...htmlNotes(t, html.ok),
  ];
  const deployed = deploy.ok && analyze(built.text, [], self);
  // The nonce's placeholder is said in its own section.
  const issues = distinctIssues(parse(built.text).issues)
    .filter((i) => issueLevel(i) === 'check' && i.code !== 'placeholder-nonce')
    .map((issue) => ({ issue, text: issueText(t, issue) }));
  const b: Built = {
    built,
    issues,
    start: base.ok ? { kind: 'policy', source: base.ok.source } : { kind: start.ok, olderBrowsers: o.olderBrowsers },
    notes,
    partial: selections.filter((s) => s.vendor.confidence === 'partial').map((s) => s.vendor.name),
    ...(deploy.ok && deployed && { deploy: { target: deploy.ok, snippet: deploySnippet(deployed, deploy.ok), headers: deploy.ok === 'meta' ? headersBesideMeta(deployed) : '' } }),
  };

  const failing = buildFailures(built, failOn.ok);
  if (format.ok === 'json') io.out(buildJson(b, t, audience.ok, failOn.ok, self, html.ok));
  else if (format.ok === 'markdown') io.out(docMarkdown(buildDoc(b, t, audience.ok, failOn.ok, version, true), t));
  else {
    // The notes on stderr, the policy alone on stdout: `csp-explained build … > policy.txt` keeps only the policy.
    // A blank line after the notes, so the policy stands apart when both show in a terminal.
    io.err(`${docText(buildDoc(b, t, audience.ok, failOn.ok, version, false), t, io.errColour)}\n`);
    io.out(b.deploy ? b.deploy.snippet : built.text);
  }
  return failing.blocked.length === 0 && failing.introduced.length === 0 ? EXIT.ok : EXIT.failed;
}
