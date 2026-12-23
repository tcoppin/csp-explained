import { placeInput, readConfigFile, type ConfigFile, type ConfigNote, type PolicyPlace } from '../csp/config-files/index.ts';
import type { Translate } from '../i18n/translator.ts';

/**
 * One part of a site with its own policies: the whole text when it is a policy, headers or HTML, or each part of a
 * server's or a host's configuration (an nginx `location`, an Apache `<Directory>`, a path in `_headers`).
 */
export interface Part {
  /** Where the part applies, `server example.com › location /admin/ (line 21)`. None for a policy. */
  title?: string;
  /** What pairs it with the same part of another file: its scope as the file writes it. */
  key: string;
  /** Its policies, as `parse` reads them. Empty when the part stops sending a policy. */
  text: string;
  /** What the file says about this part (nginx dropping the server's headers, a condition…). */
  notes: string[];
}

export interface Parts {
  parts: Part[];
  /** A configuration file: its name and format, and what it says about the file as a whole. */
  config?: { title: string; notes: string[] };
}

const sameScope = (a: string[] | undefined, b: string[]) => a !== undefined && a.length === b.length && a.every((s, i) => s === b[i]);

/** A configuration file's parts, each with its title and notes. */
function configParts(config: ConfigFile, file: string, t: Translate): Parts {
  const note = (n: ConfigNote) => t(`config.notes.${n.code}`);
  const parts = config.places.map(
    (place: PolicyPlace): Part => ({
      title: t('config.place', { where: place.scope.length > 0 ? place.scope.join(' › ') : t('config.everywhere'), line: place.line }),
      key: place.scope.join(' › '),
      text: placeInput(place),
      notes: [...new Set(config.notes.filter((n) => sameScope(n.scope, place.scope)).map(note))],
    }),
  );
  return {
    parts,
    config: {
      title: t('config.title', { file, format: t(`config.formats.${config.format}`), count: parts.length }),
      notes: [...new Set(config.notes.filter((n) => n.scope === undefined || !config.places.some((p) => sameScope(n.scope, p.scope))).map(note))],
    },
  };
}

/**
 * The parts of what was read. A file or what is piped in may be a configuration (`file` names it, `-` when piped);
 * without a name, the text is a policy, headers or HTML.
 */
export function partsOf(text: string, file: string | undefined, t: Translate): { ok: Parts } | { error: string } {
  const config = file === undefined ? undefined : readConfigFile(text, file === '-' ? undefined : file);
  if (!config) return { ok: { parts: [{ key: '', text, notes: [] }] } };
  if (config.places.length === 0) return { error: t('config.noPlaces', { file: file!, format: t(`config.formats.${config.format}`) }) };
  return { ok: configParts(config, file!, t) };
}

/** Two policies to compare: the same part of the site before and after. */
export interface PartPair {
  /** The part, when a side is a configuration. */
  title?: string;
  notes: string[];
  /** A part only one of the two files has. */
  only?: 'before' | 'after';
  before: string;
  after: string;
}

/**
 * The comparisons to make: the two sides as they are, each part of a configuration against the other side's
 * policy, or, when both are configurations, the same part of the site in each (a part only one has is compared with
 * no policy at all).
 */
export function pairParts(before: Parts, after: Parts): PartPair[] {
  if (!before.config && !after.config) return [{ notes: [], before: before.parts[0]!.text, after: after.parts[0]!.text }];
  if (!before.config || !after.config) {
    const [plain, config] = before.config ? [after, before] : [before, after];
    const text = plain.parts[0]!.text;
    return config.parts.map((p) => ({ title: p.title, notes: p.notes, before: before.config ? p.text : text, after: before.config ? text : p.text }));
  }
  const byKey = (parts: Part[]) => new Map(parts.map((p) => [p.key, p]));
  const b = byKey(before.parts);
  const a = byKey(after.parts);
  const keys = [...new Set([...b.keys(), ...a.keys()])];
  return keys.map((key) => {
    const pb = b.get(key);
    const pa = a.get(key);
    return {
      title: (pa ?? pb)!.title,
      notes: [...new Set([...(pb?.notes ?? []), ...(pa?.notes ?? [])])],
      ...(!pb && { only: 'after' as const }),
      ...(!pa && { only: 'before' as const }),
      before: pb?.text ?? '',
      after: pa?.text ?? '',
    };
  });
}
