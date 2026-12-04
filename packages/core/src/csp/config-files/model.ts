/**
 * Where a site's policy is written: a server's or a host's configuration file, read for the headers it sends. Each
 * reader keeps what the file says, line by line, and the parts of the site each policy applies to; `parse()` then
 * reads each place's policies as it reads headers.
 */
export const CONFIG_FORMATS = ['nginx', 'apache', 'headers-file', 'vercel'] as const;
export type ConfigFormat = (typeof CONFIG_FORMATS)[number];

/** A `Content-Security-Policy[-Report-Only]` header the file sends. */
export interface ConfigHeader {
  reportOnly: boolean;
  /** The policy, as the file writes it once its quotes and escapes are read. */
  value: string;
  /** Where the file writes it: the line of the directive or rule, from 1. */
  line: number;
}

/**
 * The headers sent together, for one part of the site. A response gets every header of its place, and must pass
 * every policy among them.
 */
export interface PolicyPlace {
  /**
   * What the place applies to, outermost first, as the file writes it: `server example.com`, `location /app`,
   * `VirtualHost *:443`, `/admin/*`. Empty for the file's top level.
   */
  scope: string[];
  /** Where the place starts in the file, from 1. */
  line: number;
  /** Its policy headers. None when the place stops sending a policy that the level around it sends. */
  headers: ConfigHeader[];
}

/** What a reader says about a file, beside its places (`config.notes.<code>` in the messages). */
export const CONFIG_NOTE_CODES = [
  /** nginx: this level's own `add_header` lines replace the ones around it, the policy included. */
  'not-inherited',
  /** The file removes the policy here (Apache `Header unset`, Cloudflare's `! Content-Security-Policy`). */
  'removed',
  /** The value uses a variable (`$host`, `%{…}e`): it is read as written. */
  'variable',
  /** The header is only sent under a condition the file names (`if`, `env=`, `expr=`, `has`, `missing`). */
  'conditional',
  /** Another file is included (`include`, `Include`): its headers aren't read. */
  'include',
  /** A change to the header this reader doesn't apply (Apache `Header edit`, an `expr=` value). */
  'not-applied',
  /** Several rules send a policy: a page matching more than one may get them all, and must pass each one. */
  'several-rules',
] as const;
export type ConfigNoteCode = (typeof CONFIG_NOTE_CODES)[number];

export interface ConfigNote {
  code: ConfigNoteCode;
  line: number;
  /** The place it is about, when it is about one (`PolicyPlace.scope`). */
  scope?: string[];
}

export interface ConfigFile {
  format: ConfigFormat;
  /** The places that send a policy, or stop sending one, in the file's order. */
  places: PolicyPlace[];
  notes: ConfigNote[];
}

const CSP = /^content-security-policy(-report-only)?$/i;

/** Whether a header name is a policy's, and whether it only reports. */
export function policyHeader(name: string): { reportOnly: boolean } | undefined {
  const m = CSP.exec(name.trim());
  return m ? { reportOnly: m[1] !== undefined } : undefined;
}

/** Line of each offset: `lineAt(text)(i)` is 1 for the first line. */
export function lineCounter(text: string): (offset: number) => number {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  return (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid]! <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}
