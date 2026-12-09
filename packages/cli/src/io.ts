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
    env: process.env,
    cwd: process.cwd(),
    // https://no-color.org: any value but an empty one turns colours off.
    colour: Boolean(process.stdout.isTTY) && !process.env.NO_COLOR,
    fetchPage: (url) => fetchPage(url, version),
  };
}

/** An `Io` in memory, for tests: what is written collects in `stdout` and `stderr`. */
export function memoryIo(options: { stdin?: string; files?: Record<string, string>; env?: Record<string, string>; colour?: boolean; pages?: Record<string, Partial<Page>> } = {}) {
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
    fetchPage: async (url) => {
      const page = options.pages?.[url];
      if (!page) throw new TypeError('fetch failed', { cause: Object.assign(new Error(`getaddrinfo ENOTFOUND ${new URL(url).hostname}`), { code: 'ENOTFOUND' }) });
      return { url, status: 200, headers: [], html: '', ...page };
    },
  };
  return Object.assign(written, { io });
}
