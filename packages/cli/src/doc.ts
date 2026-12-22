import type { Translate } from '@csp-explained/core/i18n';
import { markdownFooterText, markdownPlain, resultMarkdown } from './markdown.ts';
import { markdownText, terminalText } from './site.ts';
import { MARK, painter, resultLine } from './text.ts';
import type { Tone } from './view.ts';

/**
 * What `violations` and `compare` say, before it is written as text or Markdown. Text is in the messages' inline syntax (`code`,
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

export interface Doc {
  /** The Markdown's title. */
  title: string;
  blocks: Block[];
  /** `never`: nothing was checked (`--fail-on never`), said without a mark. */
  result: { text: string; tone: Tone | 'never' };
  /** The Markdown's last line: what wrote it, and the credit its sources ask for. */
  footer: { text: string; credit: string };
}

/** Words that introduce what follows: "Replace your script-src rule with:", with the language's colon. */
export const captionOf = (t: Translate) => (text: string) => t('cli.check.label', { label: text, text: '' }).trimEnd();

/** In a terminal: plain words, marks and indents, colours when it shows them. */
export function docText(doc: Doc, t: Translate, colour: boolean): string {
  const paint = painter(colour);
  const say = (text: string) => terminalText(t, text);
  const caption = captionOf(t);
  const out: string[] = [];
  const write = (blocks: Block[], indent: string) => {
    for (const b of blocks) {
      switch (b.kind) {
        case 'heading':
          out.push('', paint('bold', say(b.text)));
          break;
        case 'text':
          out.push(`${indent}${say(b.text)}`);
          break;
        case 'list':
          out.push(...b.items.map((item) => `${indent}- ${say(item)}`));
          break;
        case 'code':
          out.push(`${indent}${caption(say(b.caption))}`, `${indent}  ${paint('good', b.code)}`);
          break;
        case 'item':
          out.push('', paint(b.tone, `${MARK[b.tone]} ${say(b.title)}`));
          write(b.body, '    ');
          break;
        case 'part':
          out.push('', paint('bold', `━━ ${say(b.title)}`));
          break;
      }
    }
  };
  write(doc.blocks, '  ');
  out.push('', resultLine(doc.result, colour));
  return `${out.join('\n').replace(/^\n+/, '')}\n`;
}

/** In Markdown, for a CI job's summary or a pull request comment: the result first, then the same parts. */
export function docMarkdown(doc: Doc, t: Translate): string {
  const say = (text: string) => markdownText(t, text);
  const caption = captionOf(t);
  const out = [`## ${markdownPlain(doc.title)}`, '', resultMarkdown(doc.result)];
  const write = (blocks: Block[]) => {
    for (const b of blocks) {
      switch (b.kind) {
        case 'heading':
          out.push('', `### ${say(b.text)}`);
          break;
        case 'text':
          out.push('', say(b.text));
          break;
        case 'list':
          out.push('', ...b.items.map((item) => `- ${say(item)}`));
          break;
        case 'code':
          out.push('', caption(say(b.caption)), '', '```', b.code, '```');
          break;
        case 'item':
          out.push('', `### ${MARK[b.tone]} ${say(b.title)}`);
          write(b.body);
          break;
        case 'part':
          out.push('', '---', '', `**${markdownPlain(b.title)}**`);
          break;
      }
    }
  };
  write(doc.blocks);
  out.push('', markdownFooterText(doc.footer.text, doc.footer.credit));
  return `${out.join('\n')}\n`;
}
