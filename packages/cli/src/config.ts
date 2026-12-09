import { dirname, relative, resolve } from 'node:path';
import type { Translate } from '@csp-explained/core/i18n';
import type { Io } from './io.ts';

export const CONFIG_FILE = 'csp-explained.json';

/**
 * What `csp-explained.json` may hold: the options of `check`, written once next to the code. `explain` reads the ones it
 * has too (all but `failOn` and `format`), and `compare` its tools and settings (`tools`, `origin`, `failOn`,
 * `audience`, `lang`): its two policies are given on the command line.
 */
export interface Config {
  file?: string;
  url?: string;
  tools?: string[];
  origin?: string;
  failOn?: string;
  audience?: string;
  format?: string;
  lang?: string;
}

const STRINGS = ['file', 'url', 'origin', 'failOn', 'audience', 'format', 'lang'] as const;
const KEYS = ['$schema', ...STRINGS, 'tools'];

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
  if ('tools' in config && !(Array.isArray(config.tools) && config.tools.every((tool) => typeof tool === 'string'))) {
    return { error: t('cli.errors.config.tools', { path: shown }) };
  }
  const read = config as Config;
  return { config: { ...read, ...(read.file !== undefined && { file: relative(io.cwd, resolve(dirname(path), read.file)) }) } };
}
