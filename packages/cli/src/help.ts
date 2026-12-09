import type { ParseArgsOptionsConfig } from 'node:util';
import type { Translate } from '@csp-explained/core/i18n';
import { COMMANDS, GLOBAL_OPTIONS, takesValue, type Command } from './options.ts';

/** An option's message (`options` or `values`): the command's own wording, when it has one. */
const optionMessage = (t: Translate, group: 'options' | 'values', name: string, command?: Command) =>
  command && t.has(`cli.${group}.${command}.${name}`) ? t(`cli.${group}.${command}.${name}`) : t(`cli.${group}.${name}`);

/** What an option does, for this command. */
export const optionText = (t: Translate, name: string, command?: Command) => optionMessage(t, 'options', name, command);

/** `-h, --help`, or `--lang <en|fr>`: how an option is typed. */
export function optionName(t: Translate, name: string, config: ParseArgsOptionsConfig[string], command?: Command): string {
  const value = takesValue(config) ? ` <${optionMessage(t, 'values', name, command)}>` : '';
  return `${config.short ? `-${config.short}, ` : ''}--${name}${value}`;
}

/** Lines of two columns, the first padded to the longest. */
function table(rows: [string, string][]): string[] {
  const width = Math.max(...rows.map(([left]) => left.length));
  return rows.map(([left, right]) => `  ${left.padEnd(width)}  ${right}`);
}

const options = (t: Translate, config: ParseArgsOptionsConfig, command?: Command) =>
  table(Object.entries(config).map(([name, c]) => [optionName(t, name, c, command), optionText(t, name, command)]));

/** The help of the CLI, or of one command. */
export function helpText(t: Translate, command?: Command): string {
  if (command) {
    const own: ParseArgsOptionsConfig = COMMANDS[command];
    return [
      t(`cli.usage.${command}`),
      '',
      t(`cli.commands.${command}`),
      '',
      t('cli.help.options'),
      ...options(t, { ...own, ...GLOBAL_OPTIONS }, command),
      '',
    ].join('\n');
  }
  const commands = Object.keys(COMMANDS);
  return [
    t('cli.usage.main'),
    '',
    t('cli.help.intro'),
    '',
    ...(commands.length > 0 ? [t('cli.help.commands'), ...table(commands.map((c) => [c, t(`cli.commands.${c}`)])), ''] : []),
    t('cli.help.options'),
    ...options(t, GLOBAL_OPTIONS),
    '',
    t('cli.help.more'),
    '',
  ].join('\n');
}
