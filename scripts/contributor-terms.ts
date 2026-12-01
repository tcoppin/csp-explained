import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Whether a pull request accepts the contributor terms (CONTRIBUTOR-TERMS.md): the box of the pull request template is
 * ticked and its text unchanged. Run by .github/workflows/contributor-terms.yml, with Node alone (no install) and from
 * the base branch, so a pull request can't change its own check.
 */
const TEMPLATE = join(import.meta.dirname, '..', '.github', 'pull_request_template.md');

const oneSpace = (text: string) => text.replace(/\s+/g, ' ').trim();

/** The text of the box to tick, from the template. */
export function statementIn(template: string): string {
  const line = template.split('\n').find((l) => l.startsWith('- [ ] ') && l.includes('contributor terms'));
  if (!line) throw new Error('The pull request template has no box for the contributor terms');
  return oneSpace(line.slice('- [ ] '.length));
}

/** Text in comments isn't shown on GitHub, and a box in a code block isn't one: they accept nothing, closed or not. */
const shown = (body: string) => body.replace(/<!--[\s\S]*?(-->|$)/g, '').replace(/^ {0,3}(```|~~~)[\s\S]*?(^ {0,3}\1|$(?![\s\S]))/gm, '');

export const accepts = (body: string, statement: string) =>
  shown(body)
    .split(/\r?\n/)
    .some((line) => /^[-*] \[[xX]\] /.test(line) && oneSpace(line.slice('- [x] '.length)) === statement);

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  if (accepts(process.env.PR_BODY ?? '', statementIn(readFileSync(TEMPLATE, 'utf8')))) {
    console.log('✓ the contributor terms are accepted');
  } else {
    console.error(
      '::error::Please read CONTRIBUTOR-TERMS.md, then tick its box in the description of the pull request, without changing its text. ' +
        'If the box is missing, copy it from .github/pull_request_template.md on the main branch. This check runs again when you save.',
    );
    process.exit(1);
  }
}
