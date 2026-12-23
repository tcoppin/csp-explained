import { changeSummary, type EffectiveChange, type PolicyDiff } from '../csp/diff.ts';
import type { Audience } from '../csp/model.ts';
import type { Translate } from '../i18n/translator.ts';
import type { Block } from './blocks.ts';

/** What a change to a policy does, in words: the Compare page's. */

const code = (text: string) => `\`${text}\``;
const codes = (list: string[]) => list.map(code).join(' ');

/** How a kind of content's treatment changed, in one line: what is newly allowed or not, and the rule that decides. */
function loadLine(t: Translate, change: EffectiveChange, label: string, audience: Audience): string {
  const parts: string[] = [];
  if (change.kind === 'verdict') {
    parts.push(`${t(`map.verdict.${change.verdictAfter}`)} (${t('compare.changes.was', { verdict: t(`map.verdict.${change.verdictBefore}`) })})`);
  } else if (!change.after) parts.push(t('compare.changes.nowUnrestricted'));
  else {
    if (change.added.length > 0) parts.push(`${t(change.before ? 'compare.changes.newlyAllowed' : 'compare.changes.nowRestricted')} ${codes(change.added)}`);
    if (change.removed.length > 0) parts.push(`${t('compare.changes.noLongerAllowed')} ${codes(change.removed)}`);
    if (change.nonce) parts.push(t(`compare.changes.nonce.${change.nonce}`));
    if (change.hashesAdded) parts.push(`${t('compare.changes.hashesAdded')} ${codes(change.hashesAdded)}`);
    if (change.hashesRemoved) parts.push(`${t('compare.changes.hashesRemoved')} ${codes(change.hashesRemoved)}`);
  }
  const { before, after } = change;
  // Which rule decides is for developers and security teams, as on the site.
  if (audience !== 'simple' && after && before !== after) {
    parts.push(`(${before ? t('compare.changes.decidedBy', { after: code(after), before: code(before) }) : t('compare.changes.decidedByNew', { after: code(after) })})`);
  }
  // Each part is a sentence of its own, but the rule that decides, in brackets, goes with the one before it.
  return t('report.label', { label, text: parts.join('. ').replace(/\. \(/g, ' (') });
}

/** What one pair of policies' change does: notices, then each kind of content, then the other rules. */
export function changeBlocks(t: Translate, pair: PolicyDiff, audience: Audience): Block[] {
  const { notices, loads, others } = changeSummary(pair);
  const blocks: Block[] = notices.map((notice) => ({ kind: 'text', text: t(`compare.notice.${notice}`) }));
  if (pair.effective.length === 0 && others.length === 0) blocks.push({ kind: 'text', text: t('compare.changes.nothing') });
  if (loads.length > 0) blocks.push({ kind: 'list', items: loads.map(({ change, types }) => loadLine(t, change, types.map((type) => t(`resources.${type}`)).join(', '), audience)) });
  if (others.length > 0) {
    const items = others.map((d) => {
      const added = d.values.filter((v) => v.status === 'added').map((v) => v.raw);
      const removed = d.values.filter((v) => v.status === 'removed').map((v) => v.raw);
      const parts =
        d.status === 'added'
          ? [`${t('compare.changes.ruleAdded')}${added.length > 0 ? ` ${codes(added)}` : ''}`]
          : d.status === 'removed'
            ? [t('compare.changes.ruleRemoved')]
            : [...(added.length > 0 ? [`${t('compare.changes.valuesAdded')} ${codes(added)}`] : []), ...(removed.length > 0 ? [`${t('compare.changes.valuesRemoved')} ${codes(removed)}`] : [])];
      return t('report.label', { label: code(d.name), text: parts.join('. ') });
    });
    blocks.push({ kind: 'text', text: `**${t('compare.changes.other')}**` }, { kind: 'list', items });
  }
  return blocks;
}

/** "Policy 2 (report-only)", when there are several. */
export const policyLabel = (t: Translate, index: number, reportOnly: boolean) => t('analyzer.policy', { index: index + 1 }) + (reportOnly ? ` (${t('analyzer.reportOnlyShort')})` : '');
