import type { Translate } from '../i18n/translator.ts';
import type { Analysis, VendorCheck } from '../analysis.ts';
import { patchedPolicies } from '../analysis.ts';
import type { Vendor } from '../catalogue/types.ts';
import type { DirectiveChange } from '../csp/patch.ts';
import { findingPlace, riskText, risksToCheck } from './security.ts';

export type MessageFormat = 'email' | 'chat' | 'ticket';

export interface ItRequestOptions {
  format: MessageFormat;
  /** The user's site, if they gave it. */
  site?: string;
  /** Where this tool is hosted, for the attribution line. */
  toolUrl: string;
}

interface Sections {
  subject: string;
  intro: string;
  vendorLines: string[];
  changes: string[];
  policies: string[];
  risks: string[];
  sources: string[];
}

/** "A, B and C" in the message's language. */
const list = (t: Translate, items: string[]) => new Intl.ListFormat(t.locale, { type: 'conjunction' }).format(items);

/**
 * The analysis with each tool's text (labels, nonce how-to) in another language, for a message written in a
 * language other than the page's. Facts are the same in every language, so only the text changes.
 */
export function withVendorText(a: Analysis, vendors: Vendor[]): Analysis {
  const byId = new Map(vendors.map((v) => [v.id, v]));
  return {
    ...a,
    vendors: a.vendors.map((check) => {
      const vendor = byId.get(check.vendor.id);
      if (!vendor) return check;
      const features = new Map(vendor.features.map((f) => [f.id, f]));
      return { ...check, vendor, features: check.features.map((f) => features.get(f.id) ?? f) };
    }),
  };
}

function vendorLine(v: VendorCheck, t: Translate): string {
  const name = v.vendor.name;
  switch (v.verdict) {
    case 'allowed':
      return v.reported ? t('report.simple.okReportedLine', { vendor: name }) : t('report.simple.okLine', { vendor: name });
    case 'reported':
      return t('report.simple.reportedLine', { vendor: name });
    case 'needs-nonce':
      return t('report.simple.needsNonceLine', { vendor: name, how: v.vendor.nonce?.how ?? t('report.needsNonceNoHow') });
    case 'blocked': {
      const byType = new Map<string, Set<string>>();
      for (const r of v.results.filter((r) => r.verdict === 'blocked')) {
        const label = t(`resources.${r.requirement.type}`).toLowerCase();
        byType.set(label, (byType.get(label) ?? new Set()).add(r.requirement.source));
      }
      const items = [...byType].map(([label, sources]) => `${label} (${[...sources].join(', ')})`);
      return t('report.simple.blockedLine', { vendor: name, items: list(t, items) });
    }
  }
}

function changeLine(c: DirectiveChange, t: Translate): string {
  const values = c.added.join(' ');
  return c.created ? t('report.simple.changeCreate', { directive: c.directive, values }) : t('report.simple.changeAdd', { directive: c.directive, values });
}

function risks(a: Analysis, t: Translate): string[] {
  const out = new Set<string>();
  for (const v of a.vendors) {
    for (const r of v.results) {
      // What the patch adds: to the enforced policy, or to the report-only one that would report it.
      if (r.verdict !== 'blocked' && !r.reported) continue;
      const { type, source } = r.requirement;
      const vendor = v.vendor.name;
      if (source === "'unsafe-inline'" && (type === 'inline-script' || type === 'inline-handler')) {
        out.add(t('report.simple.risk.unsafe-inline-script', { vendor, how: v.vendor.nonce?.how ?? t('report.needsNonceNoHow') }));
      } else if (source === "'unsafe-inline'") {
        out.add(t('report.simple.risk.unsafe-inline-style', { vendor }));
      } else if (source === "'unsafe-eval'") {
        const feature = v.features.find((f) => f.requirements.some((req) => req.sources.includes(source)));
        out.add(t('report.simple.risk.unsafe-eval', { vendor, feature: feature?.label ?? '' }));
      } else if (type === 'script' && source.includes('*.')) {
        out.add(t('report.simple.risk.wildcard', { vendor, source }));
      }
    }
  }
  return [...out];
}

function sections(a: Analysis, t: Translate, opts: ItRequestOptions): Sections {
  const vendors = list(t, a.vendors.map((v) => v.vendor.name));
  const site = opts.site || t('report.simple.ourSite');
  const needsAction = a.vendors.some((v) => v.verdict !== 'allowed' || v.reported);
  // Nothing is blocked, but a report-only policy would report some of the tools.
  const onlyReported = needsAction && a.vendors.every((v) => v.verdict === 'allowed' || v.verdict === 'reported');
  const intro = !needsAction ? 'introOk' : onlyReported ? 'introReported' : 'intro';
  return {
    subject: t('report.simple.subject', { vendors }),
    intro: t(`report.simple.${intro}`, { vendors, site }),
    vendorLines: needsAction ? a.vendors.map((v) => vendorLine(v, t)) : [],
    changes: a.patches.flatMap((p) => p.changes.map((c) => changeLine(c, t))),
    policies: a.patches.length > 0 ? patchedPolicies(a).map((p) => p.text) : [],
    risks: risks(a, t),
    sources: [...new Set(a.vendors.filter((v) => v.verdict !== 'allowed' || v.reported).flatMap((v) => v.vendor.sources.map((s) => `${v.vendor.name}: ${s}`)))],
  };
}

/** A message a non-technical person can send to their IT / security team as-is. */
export function itRequest(a: Analysis, t: Translate, opts: ItRequestOptions): string {
  const s = sections(a, t, opts);
  const footer = t('report.simple.generatedBy', { site: opts.toolUrl });
  const out: string[] = [];

  if (opts.format === 'email') {
    out.push(`${t('report.simple.subjectLabel')} ${s.subject}`, '', t('report.simple.greeting'), '', s.intro);
    if (s.vendorLines.length) out.push('', ...s.vendorLines.map((l) => `- ${l}`));
    if (s.changes.length) out.push('', t('report.simple.changeTitle'), ...s.changes.map((l) => `- ${l}`));
    if (s.policies.length) out.push('', t('report.simple.fullPolicy'), '', ...s.policies.map((p) => `    ${p}`));
    if (s.risks.length) out.push('', t('report.simple.risksTitle'), ...s.risks.map((l) => `- ${l}`));
    if (s.sources.length) out.push('', t('report.simple.sources'), ...s.sources.map((l) => `- ${l}`));
    out.push('', t('report.simple.closing'), '', t('report.simple.thanks'), '', '--', footer);
  } else if (opts.format === 'chat') {
    out.push(`*${s.subject}*`, s.intro);
    if (s.vendorLines.length) out.push(...s.vendorLines.map((l) => `• ${l}`));
    if (s.changes.length) out.push('', `*${t('report.simple.changeTitle')}*`, ...s.changes.map((l) => `• ${l}`));
    if (s.policies.length) out.push('```', ...s.policies, '```');
    if (s.risks.length) out.push(`*${t('report.simple.risksTitle')}*`, ...s.risks.map((l) => `• ${l}`));
    if (s.sources.length) out.push(...s.sources.map((l) => `• ${l}`));
    out.push(t('report.simple.closing'), `_${footer}_`);
  } else {
    out.push(`## ${s.subject}`, '', s.intro);
    if (s.vendorLines.length) out.push('', ...s.vendorLines.map((l) => `- ${l}`));
    if (s.changes.length) out.push('', `### ${t('report.simple.changeTitle')}`, '', ...s.changes.map((l) => `- ${l}`));
    if (s.policies.length) out.push('', t('report.simple.fullPolicy'), '', '```', ...s.policies, '```');
    if (s.risks.length) out.push('', `### ${t('report.simple.risksTitle')}`, '', ...s.risks.map((l) => `- ${l}`));
    if (s.sources.length) out.push('', `### ${t('report.simple.sources')}`, '', ...s.sources.map((l) => `- ${l}`));
    out.push('', `_${footer}_`);
  }
  return out.join('\n');
}

/**
 * Without tools to ask for, a message asking the IT / security team about what the security review flags in the
 * policy: the same points as "Things to check", in the same plain words. Undefined when it flags nothing.
 */
export function itReview(a: Pick<Analysis, 'findings'>, t: Translate, opts: ItRequestOptions): string | undefined {
  const findings = risksToCheck(a.findings);
  if (findings.length === 0) return undefined;
  const subject = t('report.simple.review.subject');
  const intro = t('report.simple.review.intro', { site: opts.site || t('report.simple.ourSite') });
  const lines = findings.map((f) => {
    const level = t(`report.security.level.${f.level}`) + (f.maybe ? ` (${t('report.security.maybe')})` : '');
    return `${level}, ${findingPlace(f)}: ${riskText(t, f, 'simple')}`;
  });
  const footer = t('report.simple.generatedBy', { site: opts.toolUrl });
  const closing = t('report.simple.review.closing');
  if (opts.format === 'email') {
    return [`${t('report.simple.subjectLabel')} ${subject}`, '', t('report.simple.greeting'), '', intro, '', ...lines.map((l) => `- ${l}`), '', closing, '', t('report.simple.thanks'), '', '--', footer].join('\n');
  }
  if (opts.format === 'chat') return [`*${subject}*`, intro, ...lines.map((l) => `• ${l}`), closing, `_${footer}_`].join('\n');
  return [`## ${subject}`, '', intro, '', ...lines.map((l) => `- ${l}`), '', closing, '', `_${footer}_`].join('\n');
}
