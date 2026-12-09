import type { ParseArgsOptionsConfig } from 'node:util';
import type { Locale } from '@csp-explained/core/i18n';
import { optionName, optionText } from './help.ts';
import { cliTranslator } from './i18n.ts';
import { COMMANDS, GLOBAL_OPTIONS, SINCE, type Command, type OptionName } from './options.ts';

/**
 * What the site's documentation of the command (`/cli`) is written from, so that it lists what help lists, in the same
 * words. Not published: `@csp-explained/cli/reference` exists in the repository only (no such entry in `publishConfig`),
 * and the site reads it at build time.
 */
export interface OptionReference {
  name: OptionName;
  /** How it is typed: `-t, --tool <id[:feature,…][,field=value]>`. */
  usage: string;
  text: string;
  /** The version that added it. */
  since: string;
}

export interface CommandReference {
  name: Command;
  /** `csp-explained check [policy] [options]`, without "Usage:". */
  usage: string;
  text: string;
  since: string;
  options: OptionReference[];
}

export interface Reference {
  commands: CommandReference[];
  /** Options every command takes. */
  global: OptionReference[];
}

/** `Usage: csp-explained check …` → `csp-explained check …`, in every language. */
const commandLine = (usage: string) => usage.slice(usage.indexOf('csp-explained'));

export function reference(locale: Locale): Reference {
  const t = cliTranslator(locale);
  const options = (config: ParseArgsOptionsConfig, since: Record<string, string>, command?: Command): OptionReference[] =>
    Object.entries(config).map(([name, c]) => ({
      name: name as OptionName,
      usage: optionName(t, name, c, command),
      text: optionText(t, name, command),
      since: since[name]!,
    }));
  return {
    commands: (Object.keys(COMMANDS) as Command[]).map((name) => ({
      name,
      usage: commandLine(t(`cli.usage.${name}`)),
      text: t(`cli.commands.${name}`),
      since: SINCE.commands[name],
      options: options(COMMANDS[name], SINCE.options[name], name),
    })),
    global: options(GLOBAL_OPTIONS, SINCE.global),
  };
}
