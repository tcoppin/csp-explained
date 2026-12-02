import { groupByCategory, matchesTool, type Vendor } from '@csp-explained/core/catalogue';
import type { Translate } from '@csp-explained/core/i18n';
import type { ContentSource } from './content.ts';
import { EXIT, type Io } from './io.ts';
import { closeTools } from './selection.ts';

const SITE = 'https://csp-explained.com';

/** One tool in full: what to write after --tool, what each feature and address is, and where it comes from. */
function toolDetails(v: Vendor, t: Translate): string {
  const label = (label: string, text: string) => t('cli.check.label', { label, text });
  const out = [`${v.name} (${v.id})`, `  ${label(t('cli.tools.category'), t(`categories.${v.category}`))}`];
  if (v.warning) out.push(`  ! ${v.warning}`);
  out.push('', `  ${label(t('cli.tools.features'), '').trimEnd()}`);
  for (const f of v.features) {
    out.push(`    ${label(`${f.id}${f.default ? ` (${t('cli.tools.preselected')})` : ''}`, f.label)}`);
    if (f.description) out.push(`      ${f.description}`);
  }
  if (v.fields?.length) {
    out.push('', `  ${label(t('cli.tools.fields'), '').trimEnd()}`);
    for (const f of v.fields) {
      out.push(`    ${label(`${f.id}=…`, `${f.label} (${t('cli.tools.example', { example: f.example })})`)}`);
      if (f.description) out.push(`      ${f.description}`);
    }
  }
  if (v.nonce) out.push('', `  ${label(t('cli.tools.nonce'), t(v.nonce.supported ? 'cli.tools.nonceYes' : 'cli.tools.nonceNo'))}`);
  const example = [v.features.find((f) => f.default)?.id ?? v.features[0]?.id, v.fields?.[0] && `${v.fields[0].id}=${v.fields[0].example}`].filter(Boolean).join(',');
  out.push(
    '',
    `  ${label(t('cli.tools.use'), `csp-explained check --tool ${v.id}${example ? `:${example}` : ''}`)}`,
    `  ${label(t('cli.tools.sources'), v.sources.join(' '))}`,
    `  ${label(t('cli.tools.verified'), v.lastVerified)}${v.confidence === 'partial' ? ` (${t('cli.tools.partial')})` : ''}`,
    `  ${label(t('cli.tools.page'), `${SITE}${t.locale === 'en' ? '' : `/${t.locale}`}/vendors/${v.id}`)}`,
  );
  return out.join('\n');
}

/** `csp-explained tools [search]`: every tool by category, those the search matches, or one in full. */
export async function runTools(search: string | undefined, io: Io, t: Translate, content: ContentSource): Promise<number> {
  const { vendors } = await content(t.locale);
  const credit = `\n${t('cli.credit')}`;
  const exact = search && vendors.find((v) => v.id === search.toLowerCase());
  if (exact) {
    io.out(`${toolDetails(exact, t)}\n${credit}`);
    return EXIT.ok;
  }
  const groups = groupByCategory(vendors, t);
  const found = search ? groups.map((g) => ({ ...g, vendors: g.vendors.filter((v) => matchesTool(v, search, g.label) || v.id.includes(search.toLowerCase())) })).filter((g) => g.vendors.length > 0) : groups;
  if (found.length === 0) {
    const close = closeTools(vendors, search!).map((v) => `${v.id} (${v.name})`);
    io.err(close.length > 0 ? t('cli.errors.tool.unknown', { tool: search!, close: close.join(', ') }) : t('cli.errors.tool.unknownAlone', { tool: search! }));
    return EXIT.usage;
  }
  const width = Math.max(...found.flatMap((g) => g.vendors.map((v) => v.id.length)));
  const out: string[] = [];
  for (const g of found) {
    out.push(g.label);
    for (const v of g.vendors) out.push(`  ${v.id.padEnd(width)}  ${v.name}`);
    out.push('');
  }
  out.push(t('cli.tools.more'), credit);
  io.out(out.join('\n'));
  return EXIT.ok;
}
