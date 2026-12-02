import type { ParseArgsOptionsConfig } from 'node:util';
import type { Translate } from '@csp-explained/core/i18n';
import { COMMANDS, GLOBAL_OPTIONS, takesValue, type Command } from './options.ts';

/** `-h, --help`, or `--lang <en|fr>`: how an option is typed. */
function optionName(t: Translate, name: string, config: ParseArgsOptionsConfig[string]): string {
  const value = takesValue(config) ? ` <${t(`cli.values.${name}`)}>` : '';
  return `${config.short ? `-${config.short}, ` : ''}--${name}${value}`;
}

/** Lines of two columns, the first padded to the longest. */
function table(rows: [string, string][]): string[] {
  const width = Math.max(...rows.map(([left]) => left.length));
  return rows.map(([left, right]) => `  ${left.padEnd(width)}  ${right}`);
}

const options = (t: Translate, config: ParseArgsOptionsConfig) =>
  table(Object.entries(config).map(([name, c]) => [optionName(t, name, c), t(`cli.options.${name}`)]));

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
      ...options(t, own),
      ...options(t, GLOBAL_OPTIONS),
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
