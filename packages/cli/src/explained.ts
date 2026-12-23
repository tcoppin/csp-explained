import type { Translate } from '@csp-explained/core/i18n';
import { docMarkdown, docText, type Doc } from './doc.ts';
import type { Io } from './io.ts';

/** How `violations` writes what it explains. */

export const VIOLATION_FORMATS = ['text', 'json', 'markdown'] as const;
export type ViolationFormat = (typeof VIOLATION_FORMATS)[number];

/**
 * The format's version, apart from `check`'s. The JSON is an interface: renaming or removing a field, or changing what
 * one means, is a breaking change of the CLI and a new version here. Adding a field isn't.
 */
export const VIOLATIONS_JSON_VERSION = 1;

/** Writes a document in the format asked for (JSON is each input's own). */
export function writeDoc(doc: Doc, format: Exclude<ViolationFormat, 'json'>, io: Io, t: Translate) {
  io.out(format === 'markdown' ? docMarkdown(doc, t) : docText(doc, t, io.colour));
}
