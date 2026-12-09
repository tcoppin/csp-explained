import { placeInput, readConfigFile, type ConfigFile, type ConfigNote, type PolicyPlace } from '@csp-explained/core/csp';
import type { Translate } from '@csp-explained/core/i18n';
import type { Outcome } from './input.ts';

/**
 * One part of a site with its own policies: the whole text when it is a policy, headers or HTML, or each part of a
 * server's or a host's configuration (an nginx `location`, an Apache `<Directory>`, a path in `_headers`).
 */
export interface Part {
  /** Where the part applies, as `check` names it: `server example.com › location /admin/ (line 21)`. None for a policy. */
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

/** A configuration file's parts, each with its title and notes, as `check` shows them. */
function configParts(config: ConfigFile, file: string, t: Translate): Parts {
  const note = (n: ConfigNote) => t(`config.notes.${n.code}`);
  const parts = config.places.map(
    (place: PolicyPlace): Part => ({
      title: t('cli.config.place', { where: place.scope.length > 0 ? place.scope.join(' › ') : t('config.everywhere'), line: place.line }),
      key: place.scope.join(' › '),
      text: placeInput(place),
      notes: [...new Set(config.notes.filter((n) => sameScope(n.scope, place.scope)).map(note))],
    }),
  );
  return {
    parts,
    config: {
      title: t('cli.config.title', { file, format: t(`config.formats.${config.format}`), count: parts.length }),
      notes: [...new Set(config.notes.filter((n) => n.scope === undefined || !config.places.some((p) => sameScope(n.scope, p.scope))).map(note))],
    },
  };
}

/**
 * The parts of what was read. A file or what is piped in may be a configuration (`file` names it, `-` when piped);
 * text typed on the command line, or a page, is a policy, headers or HTML, as `check` reads them.
 */
export function partsOf(text: string, file: string | undefined, t: Translate): Outcome<Parts> {
  const config = file === undefined ? undefined : readConfigFile(text, file === '-' ? undefined : file);
  if (!config) return { ok: { parts: [{ key: '', text, notes: [] }] } };
  if (config.places.length === 0) return { error: t('cli.config.noPlaces', { file: file!, format: t(`config.formats.${config.format}`) }) };
  return { ok: configParts(config, file!, t) };
}
