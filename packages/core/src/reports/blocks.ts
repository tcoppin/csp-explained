import type { Translate } from '../i18n/translator.ts';
import { terminalText } from './inline.ts';

/** How something found reads: fine, to look at, or failing. Shown by a mark and words, never by colour alone. */
export type Tone = 'good' | 'warn' | 'bad';

/**
 * An explanation, before it is written as text, Markdown or data. Text is in the messages' inline syntax (`code`,
 * **strong**, [label](/path)), which each writer turns into its own.
 */
export type Block =
  | { kind: 'heading'; text: string }
  | { kind: 'text'; text: string }
  | { kind: 'list'; items: string[] }
  /** A line to copy, with what to do with it. */
  | { kind: 'code'; caption: string; code: string }
  /** One thing found: its mark and name, then what it means. */
  | { kind: 'item'; tone: Tone; title: string; body: Block[] }
  /** Where what follows applies: a part of the site in a server's configuration. */
  | { kind: 'part'; title: string };

/** Words that introduce what follows: "Replace your script-src rule with:", with the language's colon. */
export const captionOf = (t: Translate) => (text: string) => t('report.label', { label: text, text: '' }).trimEnd();

/** Blocks in plain words, a line each. */
export function plainLines(blocks: Block[], t: Translate): string[] {
  const caption = captionOf(t);
  return blocks.flatMap((b) => {
    switch (b.kind) {
      case 'code':
        return [`${caption(terminalText(t, b.caption))} ${b.code}`];
      case 'list':
        return b.items.map((i) => terminalText(t, i));
      case 'item':
        return [terminalText(t, b.title), ...plainLines(b.body, t)];
      case 'part':
        return [terminalText(t, b.title)];
      default:
        return [terminalText(t, b.text)];
    }
  });
}
