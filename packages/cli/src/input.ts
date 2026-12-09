import { resolve } from 'node:path';
import type { Translate } from '@csp-explained/core/i18n';
import type { Io } from './io.ts';

/** Where the text came from: SARIF needs a file to point at. */
export type Source = { kind: 'text' } | { kind: 'stdin' } | { kind: 'file'; path: string };

export type Outcome<T> = { ok: T } | { error: string };

export interface Given {
  /** Typed on the command line. */
  text?: string;
  /** `--file`. */
  file?: string;
  /** A file to read when nothing else is given (the config file's `file`). */
  fallbackFile?: string;
}

/** What to say when the text is given twice, or not at all: each command names what it reads. */
export interface Missing {
  twice: string;
  none: string;
}

/** A file's text, or why it couldn't be read. */
function readFile(path: string, io: Io, t: Translate): Outcome<{ text: string; source: Source }> {
  try {
    return { ok: { text: io.readFile(resolve(io.cwd, path)), source: { kind: 'file', path } } };
  } catch (e) {
    const code = (e as { code?: string }).code;
    return { error: t(code === 'ENOENT' ? 'cli.errors.noFile' : 'cli.errors.file', { path, detail: e instanceof Error ? e.message : String(e) }) };
  }
}

/**
 * The text a command reads: given on the command line, in a file, piped in, or the fallback file, in that order.
 * Empty piped input counts as none: CI runners give commands an empty input that isn't a terminal.
 */
export async function readInput(given: Given, io: Io, t: Translate, missing: Missing): Promise<Outcome<{ text: string; source: Source }>> {
  if (given.text !== undefined && given.file !== undefined) return { error: missing.twice };
  if (given.text !== undefined) return { ok: { text: given.text, source: { kind: 'text' } } };
  if (given.file !== undefined) return readFile(given.file, io, t);
  const piped = await io.stdin();
  if (piped !== undefined && piped.trim() !== '') return { ok: { text: piped, source: { kind: 'stdin' } } };
  if (given.fallbackFile !== undefined) return readFile(given.fallbackFile, io, t);
  return { error: missing.none };
}

/** An option that takes one of a few values: the value, its default, or what it can be. */
export const choice = <T extends string>(t: Translate, option: string, value: string | undefined, choices: readonly T[], fallback: T): Outcome<T> =>
  value === undefined || choices.includes(value as T)
    ? { ok: (value as T | undefined) ?? fallback }
    : { error: t('cli.errors.choice', { option, value, choices: choices.join(', ') }) };
