import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { OWN_CODES } from './text.ts';

/** What the CLI reads and writes, given to `main` so that tests can run it without a terminal. */
export interface Io {
  out(text: string): void;
  err(text: string): void;
  /** What was piped in, or undefined when the input is a terminal. */
  stdin(): Promise<string | undefined>;
  readFile(path: string): string;
  /** The files in a folder and its subfolders, as paths relative to it; undefined when the path isn't a folder. */
  listFiles(path: string): string[] | undefined;
  env: Record<string, string | undefined>;
  cwd: string;
  /** Whether what is written to `out` may have colours: a terminal, and no `NO_COLOR`. */
  colour: boolean;
  /** The same for `err`, which may go elsewhere: `build > policy.txt` keeps its notes on the terminal. */
  errColour: boolean;
  /** Requests a page, following redirects. Throws when there is no answer. */
  fetchPage(url: string): Promise<Page>;
}

/** A page's response, as `--url` reads it. */
export interface Page {
  /** The address that answered, after redirects. */
  url: string;
  status: number;
  headers: [string, string][];
  /** The HTML, or nothing when the response is something else. */
  html: string;
}

/** Who asks, for the sites' logs: the command, its version and where it's documented. Nothing about the user. */
export const userAgent = (version: string) => `csp-explained/${version} (+https://csp-explained.com/cli)`;
/** Enough for any page's <head>: a policy further down has no effect anyway. */
const MAX_HTML = 5 * 1024 * 1024;
const TIMEOUT = 15_000;

async function fetchPage(url: string, version: string): Promise<Page> {
  const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT), headers: { 'user-agent': userAgent(version), accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5' } });
  const headers = [...response.headers.entries()];
  const type = response.headers.get('content-type') ?? '';
  let html = '';
  if (/html/i.test(type) && response.body) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      html += decoder.decode(value, { stream: true });
      if (size >= MAX_HTML) {
        await reader.cancel();
        break;
      }
    }
  } else await response.body?.cancel();
  return { url: response.url || url, status: response.status, headers, html };
}

/**
 * Control characters: escape sequences (which can set the terminal's title, write a link or clear the screen), a
 * carriage return (which writes over a line), and what writes text backwards. Our own colours are taken out first.
 */
const CONTROL = /\x1b\[[0-9;]*m|[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g;
const ZWSP = '\u200b';

/**
 * What is written made safe to show and to log: policies, pages and reports come from anyone (any visitor's browser
 * sends reports). No control character, but the CLI's own colours when it writes them. No line GitHub Actions would
 * run as a workflow command: `::` at its start, or `##[` anywhere (the older form), gets a zero-width space between its
 * two marks, so the text still reads the same.
 */
export function safeText(text: string, colour: boolean): string {
  return text
    .replace(CONTROL, (m) => (colour && OWN_CODES.has(m) ? m : ''))
    .replace(/^(\s*):(?=:)/gm, `$1:${ZWSP}`)
    .replace(/#(?=#\[)/g, `#${ZWSP}`);
}

/** The same `Io`, writing only `safeText`. */
export const terminalSafe = (io: Io): Io => ({ ...io, out: (text) => io.out(safeText(text, io.colour)), err: (text) => io.err(safeText(text, io.errColour)) });

/** Exit codes: everything passed, a check failed, or the command couldn't run as written. */
export const EXIT = { ok: 0, failed: 1, usage: 2 } as const;

async function readStdin(): Promise<string | undefined> {
  if (process.stdin.isTTY) return undefined;
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

export function processIo(version: string): Io {
  return {
    out: (text) => void process.stdout.write(text.endsWith('\n') ? text : `${text}\n`),
    err: (text) => void process.stderr.write(text.endsWith('\n') ? text : `${text}\n`),
    stdin: readStdin,
    readFile: (path) => readFileSync(path, 'utf8'),
    listFiles: (path) => {
      try {
        if (!statSync(path).isDirectory()) return undefined;
      } catch {
        return undefined;
      }
      return readdirSync(path, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => relative(path, join(e.parentPath, e.name)));
    },
    env: process.env,
    cwd: process.cwd(),
    // https://no-color.org: any value but an empty one turns colours off.
    colour: Boolean(process.stdout.isTTY) && !process.env.NO_COLOR,
    errColour: Boolean(process.stderr.isTTY) && !process.env.NO_COLOR,
    fetchPage: (url) => fetchPage(url, version),
  };
}

/** An `Io` in memory, for tests: what is written collects in `stdout` and `stderr`. */
export function memoryIo(options: { stdin?: string; files?: Record<string, string>; env?: Record<string, string>; colour?: boolean; errColour?: boolean; pages?: Record<string, Partial<Page>> } = {}) {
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
    listFiles: (path) => {
      const inside = Object.keys(options.files ?? {}).filter((f) => f.startsWith(`${path.replace(/\/$/, '')}/`));
      return inside.length > 0 ? inside.map((f) => f.slice(path.replace(/\/$/, '').length + 1)) : undefined;
    },
    env: { LANG: 'en_US.UTF-8', ...options.env },
    cwd: '/project',
    colour: options.colour ?? false,
    errColour: options.errColour ?? false,
    fetchPage: async (url) => {
      const page = options.pages?.[url];
      if (!page) throw new TypeError('fetch failed', { cause: Object.assign(new Error(`getaddrinfo ENOTFOUND ${new URL(url).hostname}`), { code: 'ENOTFOUND' }) });
      return { url, status: 200, headers: [], html: '', ...page };
    },
  };
  return Object.assign(written, { io });
}
