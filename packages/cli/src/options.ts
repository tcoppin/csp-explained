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
export const COMMANDS = {
  check: {
    file: { type: 'string', short: 'f' },
    tool: { type: 'string', short: 't', multiple: true },
    origin: { type: 'string' },
    'fail-on': { type: 'string' },
    audience: { type: 'string' },
    format: { type: 'string' },
    config: { type: 'string', short: 'c' },
  },
  tools: {},
} as const satisfies Record<string, ParseArgsOptionsConfig>;

export type Command = keyof typeof COMMANDS;
export type OptionName = keyof typeof GLOBAL_OPTIONS | { [C in Command]: keyof (typeof COMMANDS)[C] }[Command];

/**
 * The version that added each command and option, which the site's documentation shows ("since 0.2.0"). A new one gets
 * the version its release will have: the next minor one while we're at 0.x (see CONTRIBUTING.md › The packages' versions).
 */
export const SINCE: { commands: Record<Command, string>; options: Record<OptionName, string> } = {
  commands: { check: '0.2.0', tools: '0.2.0' },
  options: {
    help: '0.2.0',
    version: '0.2.0',
    lang: '0.2.0',
    file: '0.2.0',
    tool: '0.2.0',
    origin: '0.2.0',
    'fail-on': '0.2.0',
    audience: '0.2.0',
    format: '0.2.0',
    config: '0.2.0',
  },
};
export const isCommand = (name: string): name is Command => Object.hasOwn(COMMANDS, name);

/** The value an option takes, for help (`--lang <en|fr>`), as `cli.values.<name>` says it; none for a switch. */
export const takesValue = (config: ParseArgsOptionsConfig[string]) => config.type === 'string';
