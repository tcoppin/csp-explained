import { describe, expect, it } from 'vitest';
import { helpText } from './help.ts';
import { cliTranslator } from './i18n.ts';
import { COMMANDS, GLOBAL_OPTIONS } from './options.ts';
import { reference } from './reference.ts';

describe("the site's reference of the command", () => {
  it('lists every command and option, in the order help does', () => {
    const { commands, global } = reference('en');
    expect(commands.map((c) => c.name)).toEqual(Object.keys(COMMANDS));
    expect(global.map((o) => o.name)).toEqual(Object.keys(GLOBAL_OPTIONS));
    for (const command of commands) expect(command.options.map((o) => o.name)).toEqual(Object.keys(COMMANDS[command.name]));
  });

  it('writes each one as help does, in each language', () => {
    for (const locale of ['en', 'fr'] as const) {
      const { commands, global } = reference(locale);
      for (const command of commands) {
        const help = helpText(cliTranslator(locale), command.name);
        expect(help).toContain(command.usage);
        expect(help).toContain(command.text);
        for (const option of [...command.options, ...global]) expect(help).toContain(`${option.usage}  `);
      }
    }
    const check = reference('en').commands.find((c) => c.name === 'check')!;
    expect(check.usage).toBe('csp-explained check [policy] [options]');
    expect(check.options.find((o) => o.name === 'tool')!.usage).toBe('-t, --tool <id[:feature,…][,field=value]>');
    expect(reference('fr').commands.find((c) => c.name === 'check')!.usage).toBe('csp-explained check [politique] [options]');
  });

  it('says which version added each one', () => {
    const { commands, global } = reference('en');
    const versions = [...commands, ...commands.flatMap((c) => c.options), ...global].map((x) => x.since);
    for (const version of versions) expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(commands.find((c) => c.name === 'check')!.since).toBe('0.2.0');
  });
});
