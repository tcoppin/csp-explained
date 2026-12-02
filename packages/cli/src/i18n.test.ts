import type { ParseArgsOptionsConfig } from 'node:util';
import { describe, expect, it } from 'vitest';
import { CORE_MESSAGES } from '@csp-explained/core/i18n';
import { helpText } from './help.ts';
import { CLI_MESSAGES, cliTranslator, LOCALES } from './i18n.ts';
import { COMMANDS, GLOBAL_OPTIONS } from './options.ts';

function leaves(node: unknown, prefix = ''): [string, string][] {
  if (typeof node === 'string') return [[prefix, node]];
  return Object.entries(node as object).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k));
}

describe("the CLI's messages", () => {
  it('have the same keys and placeholders in every language', () => {
    const shape = (messages: object) => leaves(messages).map(([key, text]) => [key, [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()]);
    for (const locale of LOCALES) expect(shape(CLI_MESSAGES[locale])).toEqual(shape(CLI_MESSAGES.en));
  });

  it("are all under cli.*, so none is also one of the core's", () => {
    for (const locale of LOCALES) {
      expect(Object.keys(CLI_MESSAGES[locale])).toEqual(['cli']);
      expect(Object.keys(CORE_MESSAGES[locale])).not.toContain('cli');
    }
  });

  it.each(LOCALES)('give every command and option its text (%s)', (locale) => {
    const t = cliTranslator(locale);
    const configs: ParseArgsOptionsConfig[] = [GLOBAL_OPTIONS, ...Object.values<ParseArgsOptionsConfig>(COMMANDS)];
    const options = configs.flatMap((o) => Object.entries(o));
    const keys = [
      ...Object.keys(COMMANDS).flatMap((c) => [`cli.commands.${c}`, `cli.usage.${c}`]),
      ...options.map(([name]) => `cli.options.${name}`),
      ...options.filter(([, o]) => o.type === 'string').map(([name]) => `cli.values.${name}`),
    ];
    expect(keys.filter((key) => !t.has(key))).toEqual([]);
    for (const command of [undefined, ...Object.keys(COMMANDS)] as (keyof typeof COMMANDS | undefined)[]) {
      expect(helpText(t, command)).not.toMatch(/(^|\s)cli\.[a-z]|\{\w+\}/);
    }
  });
});
