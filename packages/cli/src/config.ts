import { dirname, relative, resolve } from 'node:path';
import type { Translate } from '@csp-explained/core/i18n';
import type { Io } from './io.ts';

export const CONFIG_FILE = 'csp-explained.json';

/** A tool the catalogue doesn't know: its name, and the addresses each kind of content it loads comes from. */
export interface OwnTool {
  name: string;
  /** By kind of content (`script`, `connect`…, as `OWN_TOOL_TYPES` lists them). */
  needs: Record<string, string[]>;
}

/**
 * What `csp-explained.json` may hold: the options of `check`, written once next to the code. `explain` reads the ones it
 * has too (all but `failOn` and `format`), and `compare` its tools and settings (`tools`, `origin`, `failOn`,
 * `audience`, `lang`): its two policies are given on the command line. `build` reads the tools and settings too: it
 * builds on the policy given on its command line, never on `file` or `url`. `build` also reads `ownTools`.
 */
export interface Config {
  file?: string;
  url?: string;
  tools?: string[];
  ownTools?: OwnTool[];
  origin?: string;
  failOn?: string;
  audience?: string;
  format?: string;
  lang?: string;
}

const STRINGS = ['file', 'url', 'origin', 'failOn', 'audience', 'format', 'lang'] as const;
const KEYS = ['$schema', ...STRINGS, 'tools', 'ownTools'];

const isStringList = (value: unknown) => Array.isArray(value) && value.every((item) => typeof item === 'string');

/** `{ "name": "…", "needs": { "script": ["…"] } }`, with a name. */
function isOwnTool(value: unknown): value is OwnTool {
  if (typeof value !== 'object' || value === null) return false;
  const { name, needs } = value as Record<string, unknown>;
  return typeof name === 'string' && name.trim() !== '' && typeof needs === 'object' && needs !== null && !Array.isArray(needs) && Object.values(needs).every(isStringList);
}

/**
 * The config file given with `--config`, or `csp-explained.json` in the current folder when there is one. Its `file`
 * is relative to the config file's folder, and comes back relative to the current one.
 */
export function readConfig(io: Io, t: Translate, asked: string | undefined): { config: Config } | { error: string } {
  const path = resolve(io.cwd, asked ?? CONFIG_FILE);
  const shown = relative(io.cwd, path) || CONFIG_FILE;
  let text: string;
  try {
    text = io.readFile(path);
  } catch (e) {
    if ((e as { code?: string }).code === 'ENOENT' && asked === undefined) return { config: {} };
    return { error: t('cli.errors.noFile', { path: shown }) };
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return { error: t('cli.errors.config.json', { path: shown, detail: e instanceof Error ? e.message : String(e) }) };
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return { error: t('cli.errors.config.object', { path: shown }) };
  const config = data as Record<string, unknown>;
  const unknown = Object.keys(config).find((key) => !KEYS.includes(key));
  if (unknown) return { error: t('cli.errors.config.key', { path: shown, key: unknown, keys: KEYS.slice(1).join(', ') }) };
  for (const key of STRINGS) {
    if (key in config && typeof config[key] !== 'string') return { error: t('cli.errors.config.string', { path: shown, key }) };
  }
  if ('tools' in config && !isStringList(config.tools)) {
    return { error: t('cli.errors.config.tools', { path: shown }) };
  }
  if ('ownTools' in config && !(Array.isArray(config.ownTools) && config.ownTools.every(isOwnTool))) {
    return { error: t('cli.errors.config.ownTools', { path: shown }) };
  }
  const read = config as Config;
  return { config: { ...read, ...(read.file !== undefined && { file: relative(io.cwd, resolve(dirname(path), read.file)) }) } };
}
