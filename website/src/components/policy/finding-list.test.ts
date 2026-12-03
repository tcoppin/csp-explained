import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import { analyze, type SecurityFinding } from '@csp-explained/core';
import { translator } from '../../i18n';
import { Findings } from '../analyzer/ReportDocument';
import { I18n } from '../ui/i18n';
import { FindingList } from './FindingList';

const t = translator('en');
const finding = (f: Partial<SecurityFinding>): SecurityFinding => ({ id: 'x', level: 'info', maybe: false, directive: '', description: '', policyIndex: 0, reportOnly: false, ...f });
// About the whole policy: a check of the evaluator that crashed (csp/security.ts in the core) has no place to name.
const failed = finding({ id: 'check-failed' });
const inline = finding({ id: 'script-unsafe-inline', level: 'high', directive: 'script-src', value: "'unsafe-inline'" });

/** The `<code>` elements of each item: where each finding is. */
const places = (html: string) => html.split('<li').slice(1).map((item) => [...item.matchAll(/<code>(.*?)<\/code>/g)].map((m) => m[1]));

describe('a finding about the whole policy', () => {
  it('shows no empty place in the security review, only its words', () => {
    const html = renderToString(h(I18n.Provider, { value: t }, h(FindingList, { findings: [inline, failed] })));
    expect(places(html)).toEqual([["script-src 'unsafe-inline'"], []]);
    expect(html).toContain(t('findings.check-failed'));
  });

  it('shows no empty place in a saved or printed report either', () => {
    const html = renderToString(h(Findings, { t, findings: [inline, failed], analysis: analyze("script-src 'unsafe-inline'", []) }));
    expect(places(html)).toEqual([["script-src 'unsafe-inline'"], []]);
  });
});
