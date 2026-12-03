import type { Translate } from '@csp-explained/core/i18n';
import { MARK } from './text.ts';
import type { CheckView, FindingView } from './view.ts';

/** Text that Markdown would otherwise read as formatting: `*` in `https://*.example.com`, `<meta>`. */
const plain = (text: string) => text.replace(/[\\*_<>[\]]/g, '\\$&');
/** A value as code. Our values never hold a backtick; one that does is written with two. */
const code = (text: string) => (text.includes('`') ? `\`\` ${text} \`\`` : `\`${text}\``);

/**
 * The report as Markdown, for a CI job's summary (`$GITHUB_STEP_SUMMARY`) or a pull request comment: the same parts as
 * in the terminal.
 */
export function markdownReport(view: CheckView, t: Translate, version: string): string {
  const label = (label: string, text: string) => t('cli.check.label', { label, text });
  const finding = (f: FindingView) => `- ${MARK[f.tone]} ${label(`**${f.level}**${f.where ? ` ${code(f.where)}` : ''}${f.policy ? ` [${plain(f.policy)}]` : ''}`, plain(f.text))}`;
  const { result } = view;
  const out: string[] = [`## ${t('cli.check.title')}`, '', result.tone === 'never' ? `**${result.text}**` : `**${MARK[result.tone]} ${plain(result.text)}**`];

  if (view.reportOnly) out.push('', `> ${view.reportOnly}`);

  if (view.tools.length > 0) {
    out.push('', `### ${t('cli.check.tools')}`, '');
    for (const tool of view.tools) {
      out.push(`- ${MARK[tool.tone]} ${label(`**${plain(tool.check.vendor.name)}**`, plain(tool.verdict))}`);
      for (const line of tool.lines) {
        out.push(`  - ${t(`cli.requirement.${line.verdict}`, { what: `${plain(line.resource)} ${code(line.source)}`, directive: code(line.directive) })}`);
      }
      if (tool.nonce) out.push(`  - ${plain(tool.nonce)}`);
    }
  }

  if (view.issues.length > 0) {
    out.push('', `### ${t('issues.title')}`, '');
    for (const i of view.issues) out.push(`- ${MARK[i.tone]} ${label(`**${i.level}**`, plain(i.text))}`);
  }

  out.push('', `### ${t('report.security.title')}`, '', view.summary);
  if (view.noFindings) out.push('', view.noFindings);
  if (view.findings.length > 0) out.push('', ...view.findings.map(finding));

  if (view.change) {
    out.push('', `### ${t('cli.check.change')}`, '', '```diff', view.change.diff, '```', '', `**${t('report.developer.full')}**`, '', '```');
    for (const p of view.change.policies) out.push(`${p.header}: ${p.text}`);
    out.push('```');
    if (view.change.introduced.length > 0) out.push('', `**${t('report.security.introduced')}**`, '', ...view.change.introduced.map(finding));
  }

  out.push('', `<sub>${plain(t('cli.check.footer', { version }))} ${plain(t('report.security.attribution'))}</sub>`);
  return `${out.join('\n')}\n`;
}
