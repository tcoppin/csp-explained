import { looksLikeApache, readApache } from './apache.ts';
import { looksLikeHeadersFile, readHeadersFile } from './headers-file.ts';
import type { ConfigFile, PolicyPlace } from './model.ts';
import { looksLikeNginx, readNginx } from './nginx.ts';
import { readVercel } from './vercel.ts';

export { CONFIG_FORMATS, CONFIG_NOTE_CODES } from './model.ts';
export type { ConfigFile, ConfigFormat, ConfigHeader, ConfigNote, ConfigNoteCode, PolicyPlace } from './model.ts';

/**
 * The policies a configuration file sends, by the part of the site they apply to: nginx, Apache (`.htaccess` too),
 * `_headers` (Netlify, Cloudflare Pages) and `vercel.json`. The file's name, when known, decides; otherwise what it
 * says. Undefined when it is none of them: a policy, headers or HTML, which `parse()` reads as they are.
 */
export function readConfigFile(text: string, fileName?: string): ConfigFile | undefined {
  const name = fileName?.split(/[\\/]/).pop()?.toLowerCase() ?? '';
  if (name === '_headers') return readHeadersFile(text);
  if (name === 'vercel.json') return readVercel(text);
  if (name === '.htaccess' || /^(httpd|apache2?)\.conf$/.test(name)) return readApache(text);
  if (name === 'nginx.conf') return readNginx(text);
  if (name.endsWith('.json')) return undefined;
  if (looksLikeNginx(text)) return readNginx(text);
  if (looksLikeApache(text)) return readApache(text);
  if (looksLikeHeadersFile(text)) return readHeadersFile(text);
  if (/^\s*\{/.test(text)) {
    const vercel = readVercel(text);
    if (vercel && vercel.places.length > 0) return vercel;
  }
  return undefined;
}

/** A place's policies as header lines, for `parse()`. A value's line breaks are spaces, as they are in a policy. */
export function placeInput(place: PolicyPlace): string {
  return place.headers.map((h) => `Content-Security-Policy${h.reportOnly ? '-Report-Only' : ''}: ${h.value.replace(/\s+/g, ' ').trim()}`).join('\n');
}
