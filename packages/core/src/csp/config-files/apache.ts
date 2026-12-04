import { lineCounter, policyHeader, type ConfigFile, type ConfigHeader, type ConfigNote, type PolicyPlace } from './model.ts';

/**
 * Apache httpd (`mod_headers`), in its main configuration or an `.htaccess` file. `Header [onsuccess|always] <action>
 * <name> [value] [condition]`, in the order the file gives, inside the sections around it (`<VirtualHost>`,
 * `<Directory>`, `<Location>`, `<Files…>`, `<If…>`): a section's own lines come after those of the sections around it.
 * `onsuccess` (the default) and `always` are two tables that are both sent.
 */

interface Line {
  args: string[];
  offset: number;
}

/** Physical lines joined where one ends with a backslash, without comments and blank lines. */
function logicalLines(text: string): Line[] {
  const out: Line[] = [];
  let offset = 0;
  let pending: { text: string; offset: number } | undefined;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\r$/, '');
    const start = offset;
    offset += raw.length + 1;
    const continued = line.endsWith('\\');
    const body = continued ? line.slice(0, -1) : line;
    if (pending) pending.text += body;
    else pending = { text: body, offset: start };
    if (continued) continue;
    const trimmed = pending.text.trim();
    if (trimmed !== '' && !trimmed.startsWith('#')) out.push({ args: split(trimmed), offset: pending.offset });
    pending = undefined;
  }
  return out;
}

/** Arguments separated by spaces; quotes (either kind) hold spaces, and only `\\` and `\<quote>` are escapes. */
function split(line: string): string[] {
  const args: string[] = [];
  let i = 0;
  while (i < line.length) {
    if (/\s/.test(line[i]!)) {
      i++;
      continue;
    }
    const q = line[i];
    if (q === '"' || q === "'") {
      i++;
      let value = '';
      while (i < line.length && line[i] !== q) {
        if (line[i] === '\\' && (line[i + 1] === '\\' || line[i + 1] === q)) {
          value += line[i + 1];
          i += 2;
        } else value += line[i++];
      }
      i++;
      args.push(value);
    } else {
      const start = i;
      while (i < line.length && !/\s/.test(line[i]!)) i++;
      args.push(line.slice(start, i));
    }
  }
  return args;
}

interface Sent {
  reportOnly: boolean;
  value: string;
  offset: number;
}
/** The policy headers of each table. */
type Tables = { onsuccess: Sent[]; always: Sent[] };

const ACTIONS = new Set(['set', 'append', 'add', 'merge', 'setifempty', 'unset', 'edit', 'edit*', 'echo', 'note']);

interface Section {
  scope: string[];
  offset: number;
  tables: Tables;
  /** Whether a line of its own touched a policy header. */
  touched: boolean;
  removed?: number;
}

export function readApache(text: string): ConfigFile {
  const lineOf = lineCounter(text);
  const places: PolicyPlace[] = [];
  const notes: ConfigNote[] = [];
  const top: Section = { scope: [], offset: 0, tables: { onsuccess: [], always: [] }, touched: false };
  const stack: Section[] = [top];
  const done = (section: Section) => {
    const headers: ConfigHeader[] = [...section.tables.always, ...section.tables.onsuccess].map((s) => ({
      reportOnly: s.reportOnly,
      value: s.value,
      line: lineOf(s.offset),
    }));
    if (!section.touched) return;
    places.push({ scope: section.scope, line: lineOf(section.offset), headers });
    if (headers.length === 0 && section.removed !== undefined) notes.push({ code: 'removed', line: lineOf(section.removed), scope: section.scope });
  };

  for (const { args, offset } of logicalLines(text)) {
    const first = args[0]!;
    const open = /^<([A-Za-z]+)(.*?)>?$/.exec(args.join(' '));
    if (first.startsWith('</')) {
      const closed = stack.length > 1 ? stack.pop()! : undefined;
      if (closed) done(closed);
      continue;
    }
    if (first.startsWith('<') && open) {
      const outer = stack[stack.length - 1]!;
      const name = `${open[1]}${open[2]!.replace(/>$/, '')}`.trim();
      stack.push({ scope: [...outer.scope, name], offset, tables: copy(outer.tables), touched: false });
      continue;
    }
    const section = stack[stack.length - 1]!;
    const directive = first.toLowerCase();
    if (directive === 'include' || directive === 'includeoptional') notes.push({ code: 'include', line: lineOf(offset) });
    if (directive !== 'header') continue;

    let rest = args.slice(1);
    let table: keyof Tables = 'onsuccess';
    if (rest[0] === 'always' || rest[0] === 'onsuccess') {
      table = rest[0];
      rest = rest.slice(1);
    }
    const [action = '', name = '', ...more] = rest;
    const header = policyHeader(name.replace(/:$/, ''));
    if (!header || !ACTIONS.has(action.toLowerCase())) continue;
    section.touched = true;
    const line = lineOf(offset);
    const list = section.tables[table];
    const value = more[0] ?? '';
    const condition = more.slice(action.toLowerCase() === 'edit' || action.toLowerCase() === 'edit*' ? 2 : 1);
    if (condition.some((c) => /^(env|expr)=/.test(c))) notes.push({ code: 'conditional', line, scope: section.scope });
    const sent = { reportOnly: header.reportOnly, value, offset };
    const same = (s: Sent) => s.reportOnly === header.reportOnly;
    switch (action.toLowerCase()) {
      case 'set':
        if (value.startsWith('expr=')) {
          notes.push({ code: 'not-applied', line, scope: section.scope });
          break;
        }
        section.tables[table] = [...list.filter((s) => !same(s)), sent];
        break;
      case 'setifempty':
        if (!list.some(same)) list.push(sent);
        break;
      case 'add':
        list.push(sent);
        break;
      case 'append':
      case 'merge': {
        const existing = list.find(same);
        // A comma between two policies makes two policies, each enforced.
        if (existing && !(action.toLowerCase() === 'merge' && existing.value.split(',').map((v) => v.trim()).includes(value.trim()))) {
          existing.value = `${existing.value}, ${value}`;
        } else if (!existing) list.push(sent);
        break;
      }
      case 'unset':
        section.tables[table] = list.filter((s) => !same(s));
        section.removed = offset;
        break;
      default:
        notes.push({ code: 'not-applied', line, scope: section.scope });
    }
    if (/%\{[^}]+\}[a-z]/i.test(value)) notes.push({ code: 'variable', line, scope: section.scope });
  }
  // Sections left open at the end of the file, then the top level, which comes first in the file.
  while (stack.length > 1) done(stack.pop()!);
  done(top);
  places.sort((a, b) => a.line - b.line);
  return { format: 'apache', places, notes };
}

const copy = (t: Tables): Tables => ({ onsuccess: t.onsuccess.map((s) => ({ ...s })), always: t.always.map((s) => ({ ...s })) });

/** Whether a file looks like Apache's configuration: a `Header` line that sets a header. */
export const looksLikeApache = (text: string) => /^\s*Header\s+(?:(?:always|onsuccess)\s+)?(?:set|add|append|merge|setifempty|unset)\s+\S/im.test(text);
