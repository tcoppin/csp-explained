import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { runCheck } from './check.ts';
import { packagedContent, type ContentSource } from './content.ts';
import { helpText } from './help.ts';
import { cliTranslator, localeOf, LOCALES } from './i18n.ts';
import { EXIT, type Io } from './io.ts';
import { COMMANDS, GLOBAL_OPTIONS, isCommand } from './options.ts';

/** The CLI's version: its package.json is one folder up, from `src/` as from `dist/`. */
export const VERSION = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;

/** Runs the CLI with these arguments, and gives the exit code (`EXIT`). */
export async function main(args: string[], io: Io, content: ContentSource = packagedContent): Promise<number> {
  const command = args[0] && !args[0].startsWith('-') ? args[0] : undefined;
  const rest = command ? args.slice(1) : args;
  const known = command && isCommand(command) ? command : undefined;
  const own = known ? COMMANDS[known] : {};

  let parsed;
  try {
    parsed = parseArgs({ args: rest, options: { ...GLOBAL_OPTIONS, ...own }, allowPositionals: true, strict: true });
  } catch (e) {
    // The language may not be known yet: the system's, or English.
    const t = cliTranslator(localeOf(undefined, io.env)!);
    io.err(t('cli.errors.usage', { detail: e instanceof Error ? e.message : String(e), command: known ? ` ${known}` : '' }));
    return EXIT.usage;
  }
  const { values, positionals } = parsed;

  const locale = localeOf(values.lang, io.env);
  const t = cliTranslator(locale ?? localeOf(undefined, io.env)!);
  if (!locale) {
    io.err(t('cli.errors.lang', { lang: values.lang ?? '', langs: LOCALES.join(', ') }));
    return EXIT.usage;
  }

  if (command && !known) {
    io.err(t('cli.errors.command', { command, commands: Object.keys(COMMANDS).join(', ') }));
    return EXIT.usage;
  }
  if (values.version) {
    io.out(`csp-explained ${VERSION}\n${t('cli.credit')}`);
    return EXIT.ok;
  }
  if (values.help) {
    io.out(helpText(t, known));
    return EXIT.ok;
  }
  if (known === 'check') {
    const v = values as typeof values & { file?: string; tool?: string[]; origin?: string; 'fail-on'?: string; audience?: string };
    const policy = positionals.length > 0 ? positionals.join(' ') : undefined;
    return runCheck({ policy, file: v.file, tool: v.tool ?? [], origin: v.origin, failOn: v['fail-on'], audience: v.audience }, io, t, content);
  }
  // No command: what there is to do.
  io.err(helpText(t));
  return EXIT.usage;
}
