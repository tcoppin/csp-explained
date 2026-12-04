import { lineCounter, policyHeader, type ConfigFile, type ConfigHeader, type ConfigNote, type PolicyPlace } from './model.ts';

/**
 * A `_headers` file (Netlify, Cloudflare Pages): a path on its own line, then its headers, indented, as `Name: value`.
 * A header written twice under one path is sent once, its values joined with commas: for a policy, two policies.
 * Cloudflare removes a header with `! Name`, and sends every rule's headers to a page several rules match.
 */
export function readHeadersFile(text: string): ConfigFile {
  const lineOf = lineCounter(text);
  const places: PolicyPlace[] = [];
  const notes: ConfigNote[] = [];
  let current: PolicyPlace | undefined;
  let removed: number | undefined;
  const close = () => {
    if (current && (current.headers.length > 0 || removed !== undefined)) {
      places.push(current);
      if (current.headers.length === 0) notes.push({ code: 'removed', line: removed!, scope: current.scope });
    }
    current = undefined;
    removed = undefined;
  };

  let offset = 0;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\r$/, '');
    const at = offset;
    offset += raw.length + 1;
    if (line.trim() === '' || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      close();
      current = { scope: [line.trim()], line: lineOf(at), headers: [] };
      continue;
    }
    if (!current) continue;
    const detach = /^\s*!\s*(\S+)\s*$/.exec(line);
    if (detach) {
      if (policyHeader(detach[1]!)) {
        current.headers = [];
        removed = lineOf(at);
      }
      continue;
    }
    const m = /^\s*([^:\s]+)\s*:\s*(.*)$/.exec(line);
    const header = m && policyHeader(m[1]!);
    if (!header) continue;
    const sent: ConfigHeader = { reportOnly: header.reportOnly, value: m[2]!.trim(), line: lineOf(at) };
    current.headers.push(sent);
  }
  close();
  const sending = places.filter((p) => p.headers.length > 0);
  if (sending.length > 1) notes.push({ code: 'several-rules', line: sending[1]!.line });
  return { format: 'headers-file', places, notes };
}

/** A path, then an indented `Name: value` line. */
export const looksLikeHeadersFile = (text: string) => /^(?:\/|https:\/\/)\S*[ \t]*\r?\n(?:[ \t]*#.*\r?\n)*[ \t]+!?\s*[A-Za-z0-9-]+(?::|\s*$)/m.test(text);
