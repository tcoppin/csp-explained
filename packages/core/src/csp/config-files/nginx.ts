import { lineCounter, policyHeader, type ConfigFile, type ConfigHeader, type ConfigNote, type PolicyPlace } from './model.ts';

/**
 * nginx (`ngx_http_headers_module`): `add_header` in `http`, `server`, `location` and `if` blocks. A level inherits the
 * `add_header` lines around it only when it has none of its own: one unrelated `add_header` in a `location` drops the
 * server's policy there. `add_header_inherit` (1.29.3) changes that: `merge` keeps both, `off` keeps none.
 */

interface Token {
  text: string;
  /** `{`, `}` and `;` are punctuation only when not quoted. */
  quoted: boolean;
  offset: number;
}

interface Directive {
  name: string;
  args: Token[];
  offset: number;
  block?: Directive[];
}

function tokens(text: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    if (/\s/.test(c)) {
      i++;
    } else if (c === '#') {
      while (i < text.length && text[i] !== '\n') i++;
    } else if (c === '{' || c === '}' || c === ';') {
      out.push({ text: c, quoted: false, offset: i });
      i++;
    } else if (c === '"' || c === "'") {
      const start = i++;
      let value = '';
      while (i < text.length && text[i] !== c) {
        // A backslash keeps the character after it: `\"` in a double-quoted string.
        if (text[i] === '\\' && i + 1 < text.length) {
          value += text[i + 1] === c || text[i + 1] === '\\' ? text[i + 1] : text[i]! + text[i + 1];
          i += 2;
        } else value += text[i++];
      }
      i++;
      out.push({ text: value, quoted: true, offset: start });
    } else {
      const start = i;
      while (i < text.length && !/[\s;{}]/.test(text[i]!)) i++;
      out.push({ text: text.slice(start, i), quoted: false, offset: start });
    }
  }
  return out;
}

function directives(list: Token[]): Directive[] {
  let i = 0;
  const read = (): Directive[] => {
    const out: Directive[] = [];
    while (i < list.length) {
      const first = list[i]!;
      if (!first.quoted && first.text === '}') {
        i++;
        return out;
      }
      if (!first.quoted && first.text === ';') {
        i++;
        continue;
      }
      const d: Directive = { name: first.text, args: [], offset: first.offset };
      i++;
      while (i < list.length && (list[i]!.quoted || !['{', '}', ';'].includes(list[i]!.text))) d.args.push(list[i++]!);
      const end = list[i];
      if (end && !end.quoted && end.text === '{') {
        i++;
        d.block = read();
      } else if (end && !end.quoted && end.text === ';') i++;
      out.push(d);
    }
    return out;
  };
  return read();
}

/** The blocks whose headers reach responses. */
const LEVELS = new Set(['http', 'server', 'location', 'if']);
type Inherit = 'on' | 'off' | 'merge';

interface Added {
  name: string;
  value: string;
  offset: number;
}

export function readNginx(text: string): ConfigFile {
  const lineOf = lineCounter(text);
  const places: PolicyPlace[] = [];
  const notes: ConfigNote[] = [];
  const policies = (added: Added[]): ConfigHeader[] =>
    added.flatMap((a) => {
      const header = policyHeader(a.name);
      return header ? [{ reportOnly: header.reportOnly, value: a.value, line: lineOf(a.offset) }] : [];
    });

  const visit = (block: Directive[], scope: string[], offset: number, outer: Added[], outerMode: Inherit, top: boolean) => {
    const own: Added[] = [];
    let mode = outerMode;
    for (const d of block) {
      if (d.name === 'add_header' && d.args.length >= 2) own.push({ name: d.args[0]!.text, value: d.args[1]!.text, offset: d.offset });
      if (d.name === 'add_header_inherit' && ['on', 'off', 'merge'].includes(d.args[0]?.text ?? '')) mode = d.args[0]!.text as Inherit;
      if (d.name === 'include') notes.push({ code: 'include', line: lineOf(d.offset) });
    }
    const inherited = mode === 'off' ? [] : outer;
    const current = own.length === 0 ? inherited : mode === 'merge' ? [...own, ...inherited] : own;
    const sent = policies(current);
    const before = policies(outer);
    const changed = own.length > 0 || mode !== outerMode;
    if ((top && sent.length > 0) || (!top && changed && (sent.length > 0 || before.length > 0))) {
      places.push({ scope, line: lineOf(offset), headers: sent });
      if (sent.length === 0) notes.push({ code: 'not-inherited', line: lineOf(own[0]?.offset ?? offset), scope });
      for (const h of policies(own)) {
        if (/\$[A-Za-z_{]/.test(h.value)) notes.push({ code: 'variable', line: h.line, scope });
        if (scope.some((s) => s.startsWith('if '))) notes.push({ code: 'conditional', line: h.line, scope });
      }
    }
    for (const d of block) {
      if (!d.block) continue;
      if (!LEVELS.has(d.name)) continue;
      // `http` holds the whole configuration: it adds nothing to say where a place is.
      visit(d.block, d.name === 'http' ? scope : [...scope, label(d)], d.offset, current, mode, d.name === 'http' && top);
    }
  };
  visit(directives(tokens(text)), [], 0, [], 'on', true);
  return { format: 'nginx', places, notes };
}

/** `server example.com www.example.com`, `location ~ \.php$`, `if ($http_x)`, `http`. */
function label(d: Directive): string {
  if (d.name === 'server') {
    const names = d.block?.find((c) => c.name === 'server_name')?.args.map((a) => a.text) ?? [];
    return ['server', ...names].join(' ');
  }
  return [d.name, ...d.args.map((a) => a.text)].join(' ');
}

/** Whether a file looks like nginx's configuration. */
export const looksLikeNginx = (text: string) => /(^|[\s;{])add_header\s+\S+\s/m.test(text);
