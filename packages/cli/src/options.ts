import type { ParseArgsOptionsConfig } from 'node:util';

/**
 * Every option, by command. Help is written from these lists, and so is the documentation: an option exists here or
 * nowhere. Each option's text is `cli.options.<name>`, and the value it takes `cli.values.<name>`; a command whose
 * option means something else words it in `cli.options.<command>.<name>` (and `cli.values.<command>.<name>`).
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
    url: { type: 'string', short: 'u' },
    tool: { type: 'string', short: 't', multiple: true },
    origin: { type: 'string' },
    'fail-on': { type: 'string' },
    audience: { type: 'string' },
    format: { type: 'string' },
    config: { type: 'string', short: 'c' },
  },
  explain: {
    file: { type: 'string', short: 'f' },
    url: { type: 'string', short: 'u' },
    tool: { type: 'string', short: 't', multiple: true },
    origin: { type: 'string' },
    audience: { type: 'string' },
    message: { type: 'string' },
    deploy: { type: 'string' },
    config: { type: 'string', short: 'c' },
  },
  compare: {
    tool: { type: 'string', short: 't', multiple: true },
    origin: { type: 'string' },
    'fail-on': { type: 'string' },
    audience: { type: 'string' },
    format: { type: 'string' },
    config: { type: 'string', short: 'c' },
  },
  build: {
    file: { type: 'string', short: 'f' },
    url: { type: 'string', short: 'u' },
    start: { type: 'string' },
    'older-browsers': { type: 'boolean' },
    need: { type: 'string', multiple: true },
    hash: { type: 'string', multiple: true },
    html: { type: 'string', multiple: true },
    tool: { type: 'string', short: 't', multiple: true },
    origin: { type: 'string' },
    'fail-on': { type: 'string' },
    audience: { type: 'string' },
    format: { type: 'string' },
    deploy: { type: 'string' },
    config: { type: 'string', short: 'c' },
  },
  tools: {},
  violations: {
    file: { type: 'string', short: 'f' },
    own: { type: 'string', multiple: true },
    since: { type: 'string' },
    format: { type: 'string' },
  },
} as const satisfies Record<string, ParseArgsOptionsConfig>;

export type Command = keyof typeof COMMANDS;
export type OptionName = keyof typeof GLOBAL_OPTIONS | { [C in Command]: keyof (typeof COMMANDS)[C] }[Command];
type Versions<T> = Record<keyof T, string>;

/**
 * The version that added each command and option, which the site's documentation shows ("since 0.2.0"). A new one gets
 * the version its release will have: the next minor one while we're at 0.x (see CONTRIBUTING.md › The packages' versions).
 */
export const SINCE: {
  commands: Record<Command, string>;
  /** Options every command takes. */
  global: Versions<typeof GLOBAL_OPTIONS>;
  /** Each command's own, which may have come after it. */
  options: { [C in Command]: Versions<(typeof COMMANDS)[C]> };
} = {
  commands: { check: '0.2.0', explain: '0.7.0', compare: '0.7.0', build: '0.10.0', tools: '0.2.0', violations: '0.7.0' },
  global: { help: '0.2.0', version: '0.2.0', lang: '0.2.0' },
  options: {
    check: { file: '0.2.0', url: '0.7.0', tool: '0.2.0', origin: '0.2.0', 'fail-on': '0.2.0', audience: '0.2.0', format: '0.2.0', config: '0.2.0' },
    explain: { file: '0.7.0', url: '0.7.0', tool: '0.7.0', origin: '0.7.0', audience: '0.7.0', message: '0.7.0', deploy: '0.7.0', config: '0.7.0' },
    compare: { tool: '0.7.0', origin: '0.7.0', 'fail-on': '0.7.0', audience: '0.7.0', format: '0.7.0', config: '0.7.0' },
    build: {
      file: '0.10.0',
      url: '0.10.0',
      start: '0.10.0',
      'older-browsers': '0.10.0',
      need: '0.10.0',
      hash: '0.10.0',
      html: '0.10.0',
      tool: '0.10.0',
      origin: '0.10.0',
      'fail-on': '0.10.0',
      audience: '0.10.0',
      format: '0.10.0',
      deploy: '0.10.0',
      config: '0.10.0',
    },
    tools: {},
    violations: { file: '0.7.0', own: '0.7.0', since: '0.7.0', format: '0.7.0' },
  },
};
export const isCommand = (name: string): name is Command => Object.hasOwn(COMMANDS, name);

/** The value an option takes, for help (`--lang <en|fr>`), as `cli.values.<name>` says it; none for a switch. */
export const takesValue = (config: ParseArgsOptionsConfig[string]) => config.type === 'string';
