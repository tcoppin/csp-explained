import type { ParseArgsOptionsConfig } from 'node:util';

/**
 * Every option, by command. Help is written from these lists (each option's text is `cli.options.<name>`), and so will
 * the documentation be: an option exists here or nowhere.
 */
export const GLOBAL_OPTIONS = {
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
  lang: { type: 'string' },
} as const satisfies ParseArgsOptionsConfig;

/** The commands, in the order help lists them, with their own options. Each one's text is `cli.commands.<name>`. */
export const COMMANDS = {} as const satisfies Record<string, ParseArgsOptionsConfig>;

export type Command = keyof typeof COMMANDS;
export const isCommand = (name: string): name is Command => Object.hasOwn(COMMANDS, name);

/** The value an option takes, for help (`--lang <en|fr>`), as `cli.values.<name>` says it; none for a switch. */
export const takesValue = (config: ParseArgsOptionsConfig[string]) => config.type === 'string';
