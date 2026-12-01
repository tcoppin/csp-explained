import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { accepts, statementIn } from './contributor-terms';

const read = (path: string) => readFileSync(join(import.meta.dirname, '..', path), 'utf8');
const template = read('.github/pull_request_template.md');
const statement = statementIn(template);
const ticked = template.replace('- [ ] I have read', '- [x] I have read');

describe('the contributor terms', () => {
  it('are accepted once the box is ticked, however GitHub saves it', () => {
    expect(accepts(ticked, statement)).toBe(true);
    expect(accepts(ticked.replaceAll('\n', '\r\n'), statement)).toBe(true);
    expect(accepts(`\`\`\`sh\nyarn test\n\`\`\`\n${ticked}`, statement)).toBe(true);
    expect(accepts(`Fixes a typo.\n\n* [X] ${statement}  \n`, statement)).toBe(true);
  });

  it.each([
    ['the empty template', template],
    ['no description', ''],
    ['another box ticked', template.replace('- [ ] The title', '- [x] The title')],
    ['an older or newer version', ticked.replace('version 1,', 'version 2,')],
    ['changed text', ticked.replace(', without payment to me', '')],
    ['a box in a comment', `<!-- - [x] ${statement} -->`],
    ['a box over several lines of a comment', `<!--\n- [x] ${statement}\n-->`],
    ['a box in an unclosed comment', `<!--\n- [x] ${statement}`],
    ['a quoted box', `> - [x] ${statement}`],
    ['a box in code', `    - [x] ${statement}`],
    ['a box in a code block', `\`\`\`md\n- [x] ${statement}\n\`\`\``],
    ['a box in an unclosed code block', `~~~\n- [x] ${statement}\n`],
  ])('are not accepted with %s', (_, body) => {
    expect(accepts(body, statement)).toBe(false);
  });

  it('have the same version in the terms and in the box, which says what is granted', () => {
    const version = /^Version (\d+), \d{4}-\d{2}-\d{2}$/m.exec(read('CONTRIBUTOR-TERMS.md'))![1];
    expect(statement).toContain(`version ${version},`);
    for (const words of ['**MIT**', 'CC BY 4.0', 'FSL-1.1-MIT', 'paid or closed-source', 'without payment', "employer's permission"]) {
      expect(statement).toContain(words);
    }
  });

  it('are linked wherever people read how to contribute', () => {
    for (const file of ['README.md', 'CONTRIBUTING.md', '.github/pull_request_template.md']) expect(read(file)).toContain('CONTRIBUTOR-TERMS.md)');
  });
});
