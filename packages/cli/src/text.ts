import type { Translate } from '@csp-explained/core/i18n';
import type { CheckView, FindingView, Tone } from './view.ts';

/** Colours only add to the words and marks, which say the same thing without them. */
const COLOURS: Record<Tone | 'bold', [number, number]> = { good: [32, 39], warn: [33, 39], bad: [31, 39], bold: [1, 22] };
export const MARK: Record<Tone, string> = { good: '✓', warn: '!', bad: '✗' };

/** The report `check` prints in the terminal: tools, things to check, security findings, the change to make, the result. */
export function textReport(view: CheckView, t: Translate, colour: boolean): string {
  const paint = (style: keyof typeof COLOURS, text: string) => (colour ? `\x1b[${COLOURS[style][0]}m${text}\x1b[${COLOURS[style][1]}m` : text);
  const marked = (tone: Tone, text: string) => paint(tone, `${MARK[tone]} ${text}`);
  const label = (label: string, text: string) => t('cli.check.label', { label, text });
  const out: string[] = [];
  const heading = (text: string) => out.push('', paint('bold', text));
  const finding = (f: FindingView) => {
    // A finding about the whole policy (`check-failed`) has no place to name.
    const at = [f.where, f.policy && `[${f.policy}]`].filter(Boolean).join(' ');
    return `  ${marked(f.tone, at ? label(f.level, at) : f.level)}\n    ${f.text}`;
  };

  if (view.reportOnly) out.push(paint('warn', view.reportOnly.replace(/`/g, '')));

  if (view.tools.length > 0) {
    heading(t('cli.check.tools'));
    for (const tool of view.tools) {
      out.push(`  ${marked(tool.tone, label(tool.check.vendor.name, tool.verdict))}`);
      for (const line of tool.lines) out.push(`      ${paint(line.tone, line.text)}`);
      if (tool.nonce) out.push(`      ${tool.nonce}`);
    }
  }

  if (view.issues.length > 0) {
    heading(t('issues.title'));
    for (const i of view.issues) out.push(`  ${marked(i.tone, label(i.level, i.text))}`);
  }

  heading(t('report.security.title'));
  out.push(`  ${view.summary}`);
  if (view.noFindings) out.push(`  ${view.noFindings}`);
  out.push(...view.findings.map(finding));

  if (view.change) {
    heading(t('cli.check.change'));
    out.push(...view.change.diff.split('\n').map((line) => `  ${line.startsWith('+') ? paint('good', line) : line.startsWith('-') ? paint('bad', line) : line}`));
    out.push('', `  ${label(t('report.developer.full'), '').trimEnd()}`);
    for (const p of view.change.policies) out.push(`  ${p.header}: ${p.text}`);
    if (view.change.introduced.length > 0) {
      out.push('', `  ${label(t('report.security.introduced'), '').trimEnd()}`);
      out.push(...view.change.introduced.map(finding));
    }
  }

  const { result } = view;
  out.push('', result.tone === 'never' ? paint('bold', result.text) : paint(result.tone, `${MARK[result.tone]} ${result.text}`));
  return `${out.join('\n').replace(/^\n/, '')}\n`;
}
