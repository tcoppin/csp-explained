import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { runBuild } from './build.ts';
import { runCheck } from './check.ts';
import { runCompare } from './compare.ts';
import { runExplain } from './explain.ts';
import { readConfig, type Config } from './config.ts';
import { packagedContent, type ContentSource } from './content.ts';
import { runTools } from './tools.ts';
import { runViolations } from './violations.ts';
import { helpText } from './help.ts';
import { cliTranslator, localeOf, LOCALES } from './i18n.ts';
import { EXIT, terminalSafe, type Io } from './io.ts';
import { COMMANDS, GLOBAL_OPTIONS, isCommand } from './options.ts';

/** The CLI's version: its package.json is one folder up, from `src/` as from `dist/`. */
export const VERSION = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;

/**
 * Where the command is: the first argument, or after options every command takes (`csp-explained --lang fr check …`).
 * Any other option first means there is none.
 */
function commandAt(args: string[]): number | undefined {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === '--lang') i++;
    else if (!arg.startsWith('--lang=') && !['-h', '--help', '-v', '--version'].includes(arg)) return arg.startsWith('-') ? undefined : i;
  }
  return undefined;
}

/** Runs the CLI with these arguments, and gives the exit code (`EXIT`). */
export async function main(args: string[], given: Io, content: ContentSource = packagedContent): Promise<number> {
  const io = terminalSafe(given);
  const at = commandAt(args);
  const command = at === undefined ? undefined : args[at];
  const rest = at === undefined ? args : [...args.slice(0, at), ...args.slice(at + 1)];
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

  const system = cliTranslator(localeOf(undefined, io.env)!);
  const v = values as typeof values & { config?: string; file?: string; url?: string; tool?: string[]; origin?: string; 'fail-on'?: string; audience?: string; format?: string; own?: string[]; since?: string; message?: string; deploy?: string; start?: string; 'older-browsers'?: boolean; need?: string[]; hash?: string[]; html?: string[] };

  // The config file is read before anything else, since it may set the language. Options given here win over it.
  let c: Config = {};
  if ((known === 'check' || known === 'explain' || known === 'compare' || known === 'build') && !values.help && !values.version) {
    const read = readConfig(io, system, v.config);
    if ('error' in read) {
      io.err(read.error);
      return EXIT.usage;
    }
    c = read.config;
  }

  const locale = localeOf(values.lang ?? c.lang, io.env);
  const t = locale ? cliTranslator(locale) : system;
  if (!locale) {
    io.err(t('cli.errors.lang', { lang: values.lang ?? c.lang ?? '', langs: LOCALES.join(', ') }));
    return EXIT.usage;
  }

  if (command && !known) {
    io.err(t('cli.errors.command', { command, commands: Object.keys(COMMANDS).join(', ') }));
    return EXIT.usage;
  }
  if (values.version) {
    io.out(`csp-explained ${VERSION}\n${t('report.credit')}`);
    return EXIT.ok;
  }
  if (values.help) {
    io.out(helpText(t, known));
    return EXIT.ok;
  }
  if (known === 'check') {
    const policy = positionals.length > 0 ? positionals.join(' ') : undefined;
    return runCheck(
      {
        policy,
        file: v.file,
        configFile: c.file,
        url: v.url,
        configUrl: c.url,
        tool: v.tool ?? c.tools ?? [],
        ownTools: c.ownTools ?? [],
        origin: v.origin ?? c.origin,
        failOn: v['fail-on'] ?? c.failOn,
        audience: v.audience ?? c.audience,
        format: v.format ?? c.format,
      },
      io,
      t,
      content,
      VERSION,
    );
  }
  if (known === 'explain') {
    return runExplain(
      {
        policy: positionals.length > 0 ? positionals.join(' ') : undefined,
        file: v.file,
        configFile: c.file,
        url: v.url,
        configUrl: c.url,
        tool: v.tool ?? c.tools ?? [],
        ownTools: c.ownTools ?? [],
        origin: v.origin ?? c.origin,
        audience: v.audience ?? c.audience,
        message: v.message,
        deploy: v.deploy,
      },
      io,
      t,
      content,
    );
  }
  if (known === 'compare') {
    // The config file's tools and settings, not its policy: the two policies are what is given here.
    return runCompare(
      { sides: positionals, tool: v.tool ?? c.tools ?? [], ownTools: c.ownTools ?? [], origin: v.origin ?? c.origin, failOn: v['fail-on'] ?? c.failOn, audience: v.audience ?? c.audience, format: v.format },
      io,
      t,
      content,
      VERSION,
    );
  }
  if (known === 'build') {
    // The config file's tools and settings, not its policy: what to build on is given here, or one of the starts.
    return runBuild(
      {
        policy: positionals.length > 0 ? positionals.join(' ') : undefined,
        file: v.file,
        url: v.url,
        start: v.start,
        olderBrowsers: v['older-browsers'] ?? false,
        need: v.need ?? [],
        hash: v.hash ?? [],
        html: v.html ?? [],
        tool: v.tool ?? c.tools ?? [],
        ownTools: c.ownTools ?? [],
        origin: v.origin ?? c.origin,
        failOn: v['fail-on'] ?? c.failOn,
        audience: v.audience ?? c.audience,
        format: v.format,
        deploy: v.deploy,
      },
      io,
      t,
      content,
      VERSION,
    );
  }
  if (known === 'tools') {
    if (positionals.length > 1) {
      io.err(t('cli.errors.usage', { detail: t('cli.errors.oneSearch'), command: ' tools' }));
      return EXIT.usage;
    }
    return runTools(positionals[0], io, t, content);
  }
  if (known === 'violations') {
    return runViolations({ messages: positionals.length > 0 ? positionals.join(' ') : undefined, file: v.file, format: v.format, own: v.own ?? [], since: v.since }, io, t, content, VERSION);
  }
  // No command: what there is to do.
  io.err(helpText(t));
  return EXIT.usage;
}
