import { lineCounter, policyHeader, type ConfigFile, type ConfigHeader, type ConfigNote, type PolicyPlace } from './model.ts';

/**
 * `vercel.json`: `headers`, a list of `{ source, headers: [{ key, value }], has?, missing? }`, and the older `routes`,
 * whose entries can carry `headers` as an object of names and values. Vercel doesn't say what a page matching several
 * entries gets, so each one is a place of its own.
 */
interface Rule {
  source?: string;
  src?: string;
  headers?: unknown;
  has?: unknown[];
  missing?: unknown[];
}

export function readVercel(text: string): ConfigFile | undefined {
  let json: { headers?: Rule[]; routes?: Rule[] };
  try {
    json = JSON.parse(text) as typeof json;
  } catch {
    return undefined;
  }
  if (typeof json !== 'object' || json === null) return undefined;
  const lineOf = lineCounter(text);
  // JSON keeps no positions: a value is found where the file writes it, from the previous one on.
  let from = 0;
  const lineOfText = (written: string) => {
    const at = text.indexOf(written, from);
    if (at < 0) return lineOf(from);
    from = at + written.length;
    return lineOf(at);
  };
  const places: PolicyPlace[] = [];
  const notes: ConfigNote[] = [];
  const rules: [Rule, 'headers' | 'routes'][] = [
    ...(Array.isArray(json.headers) ? json.headers.map((r) => [r, 'headers'] as [Rule, 'headers']) : []),
    ...(Array.isArray(json.routes) ? json.routes.map((r) => [r, 'routes'] as [Rule, 'routes']) : []),
  ];
  for (const [rule, kind] of rules) {
    if (typeof rule !== 'object' || rule === null) continue;
    const source = String(rule.source ?? rule.src ?? '');
    const pairs: [string, string][] =
      kind === 'headers'
        ? (Array.isArray(rule.headers) ? rule.headers : []).flatMap((h: { key?: unknown; value?: unknown }) => (typeof h?.key === 'string' && typeof h.value === 'string' ? [[h.key, h.value] as [string, string]] : []))
        : rule.headers && typeof rule.headers === 'object'
          ? Object.entries(rule.headers as Record<string, unknown>).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v] as [string, string]] : []))
          : [];
    const line = lineOfText(JSON.stringify(source));
    const headers: ConfigHeader[] = pairs.flatMap(([key, value]) => {
      const header = policyHeader(key);
      return header ? [{ reportOnly: header.reportOnly, value, line: lineOfText(JSON.stringify(value)) }] : [];
    });
    if (headers.length === 0) continue;
    const scope = [source];
    places.push({ scope, line, headers });
    if ((rule.has?.length ?? 0) > 0 || (rule.missing?.length ?? 0) > 0) notes.push({ code: 'conditional', line, scope });
  }
  if (places.length > 1) notes.push({ code: 'several-rules', line: places[1]!.line });
  return { format: 'vercel', places, notes };
}
