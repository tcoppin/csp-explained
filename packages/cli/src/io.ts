import { readFileSync } from 'node:fs';

/** What the CLI reads and writes, given to `main` so that tests can run it without a terminal. */
export interface Io {
  out(text: string): void;
  err(text: string): void;
  /** What was piped in, or undefined when the input is a terminal. */
  stdin(): Promise<string | undefined>;
  readFile(path: string): string;
  env: Record<string, string | undefined>;
  cwd: string;
  /** Whether what is written to `out` may have colours: a terminal, and no `NO_COLOR`. */
  colour: boolean;
}

/** Exit codes: everything passed, a check failed, or the command couldn't run as written. */
export const EXIT = { ok: 0, failed: 1, usage: 2 } as const;

async function readStdin(): Promise<string | undefined> {
  if (process.stdin.isTTY) return undefined;
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

export function processIo(): Io {
  return {
    out: (text) => void process.stdout.write(text.endsWith('\n') ? text : `${text}\n`),
    err: (text) => void process.stderr.write(text.endsWith('\n') ? text : `${text}\n`),
    stdin: readStdin,
    readFile: (path) => readFileSync(path, 'utf8'),
    env: process.env,
    cwd: process.cwd(),
    // https://no-color.org: any value but an empty one turns colours off.
    colour: Boolean(process.stdout.isTTY) && !process.env.NO_COLOR,
  };
}

/** An `Io` in memory, for tests: what is written collects in `stdout` and `stderr`. */
export function memoryIo(options: { stdin?: string; files?: Record<string, string>; env?: Record<string, string>; colour?: boolean } = {}) {
  const written = { stdout: '', stderr: '' };
  const io: Io = {
    out: (text) => void (written.stdout += text.endsWith('\n') ? text : `${text}\n`),
    err: (text) => void (written.stderr += text.endsWith('\n') ? text : `${text}\n`),
    stdin: async () => options.stdin,
    readFile: (path) => {
      const content = options.files?.[path];
      if (content === undefined) throw Object.assign(new Error(`ENOENT: no such file or directory, open '${path}'`), { code: 'ENOENT' });
      return content;
    },
    env: { LANG: 'en_US.UTF-8', ...options.env },
    cwd: '/project',
    colour: options.colour ?? false,
  };
  return Object.assign(written, { io });
}
