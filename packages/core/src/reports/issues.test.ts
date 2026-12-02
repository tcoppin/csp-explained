import { describe, expect, it } from 'vitest';
import { DIRECTIVES } from '../csp/directives.ts';
import { parse } from '../csp/parser.ts';
import { LOCALES, translator } from '../i18n/translator.ts';
import { issueText } from './issues.ts';

const deprecated = [...DIRECTIVES.values()].filter((d) => d.deprecated).map((d) => d.name);

describe('issueText', () => {
  it.each(LOCALES)('has its own message for each deprecated directive (%s)', (locale) => {
    const t = translator(locale);
    for (const name of deprecated) expect(t.has(`issues.deprecated.${name}`), name).toBe(true);
  });

  it('never says report-uri has no effect: it still works, and some browsers only report through it', () => {
    const issue = parse('report-uri /csp').issues.find((i) => i.code === 'deprecated-directive')!;
    expect(issueText(translator('en'), issue)).toContain('still works');
    expect(issueText(translator('en'), issue)).not.toContain('no effect');
  });

  it('fills in the directive and the value, without its quotes', () => {
    const issue = parse('script-src self').issues.find((i) => i.code === 'missing-quotes')!;
    expect(issueText(translator('en'), issue)).toBe(`"self" in script-src should be written with quotes ('self'). Without them the browser treats it as a website name.`);
  });
});
