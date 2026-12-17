import { explainSource, type ContentBundle } from '@csp-explained/core/explanations';
import { changeSummary, classify, type DirectiveDiff, type EffectiveChange, type PolicyDiff, type PolicyNotice, type Audience } from '@csp-explained/core/csp';
import { changeRisks, type ChangeRisk, type Comparison, type SecurityFinding } from '@csp-explained/core';
import { highlightClass } from '../policy/PolicyView';
import { MayBreakTag, RiskTag } from '../policy/RiskTag';
import { useT } from '../ui/i18n';

const expr = (raw: string) => classify(raw, { start: 0, end: raw.length });

/** Added or removed: a mark before the label, which says it in words (the mark is for the eye). */
function Label({ text, added }: { text: string; added: boolean }) {
  return (
    <span class="change-label">
      <span class="change-mark" aria-hidden="true">
        {added ? '+' : '−'}
      </span>
      {text}
    </span>
  );
}

/**
 * Sources as highlighted chips, with what each means for everyone (hosts speak for themselves), and the risk the
 * security review says each one fixes (removed) or brings (added).
 */
function Chips({
  sources,
  audience,
  content,
  removed,
  risks,
}: {
  sources: string[];
  audience: Audience;
  content: ContentBundle;
  removed?: boolean;
  risks?: Record<string, SecurityFinding[]>;
}) {
  return (
    <ul class="chips">
      {sources.map((raw) => {
        const v = expr(raw);
        return (
          <li key={raw}>
            <code class={removed ? 'tok' : `tok ${highlightClass(v)}`}>{raw}</code>
            {audience === 'simple' && v.kind !== 'host' && <span class="chip-note">{explainSource(content, v)?.title}</span>}
            {risks?.[raw] && <RiskTag findings={risks[raw]} kind={removed ? 'fixes' : 'adds'} />}
          </li>
        );
      })}
    </ul>
  );
}

function ChangeRow({ change, risk, label, audience, content }: { change: EffectiveChange; risk: ChangeRisk; label: string; audience: Audience; content: ContentBundle }) {
  const t = useT();
  const { before, after } = change;
  const via = audience !== 'simple' && after && before !== after && (
    <span class="via">
      {before ? t('compare.changes.decidedBy', { after, before }) : t('compare.changes.decidedByNew', { after })}
    </span>
  );
  if (change.kind === 'verdict') {
    return (
      <tr>
        <th scope="row">{label}</th>
        <td>
          {/* Facts in plain ink; the tags say what the change fixes, brings or may break. */}
          <span class="verdict">{t(`map.verdict.${change.verdictAfter}`)}</span>
          <RiskTag findings={risk.verdictFixed} kind="fixes" />
          <RiskTag findings={risk.verdictIntroduced} kind="adds" />
          {risk.mayBreak && <MayBreakTag />}
          <span class="was">{t('compare.changes.was', { verdict: t(`map.verdict.${change.verdictBefore}`) })}</span>
          {via && <> {via}</>}
        </td>
      </tr>
    );
  }
  return (
    <tr>
      <th scope="row">{label}</th>
      <td>
        {!change.after ? (
          <p class="change-line">
            <span class="verdict-unrestricted">{t('compare.changes.nowUnrestricted')}</span>
          </p>
        ) : (
          <>
            {change.added.length > 0 && (
              <div class="change-line change-added">
                <Label text={t(change.before ? 'compare.changes.newlyAllowed' : 'compare.changes.nowRestricted')} added />
                <Chips sources={change.added} audience={audience} content={content} risks={risk.introduced} />
              </div>
            )}
            {change.removed.length > 0 && (
              <div class="change-line change-removed">
                <Label text={t('compare.changes.noLongerAllowed')} added={false} />
                <Chips sources={change.removed} audience={audience} content={content} removed risks={risk.fixed} />
              </div>
            )}
            {change.nonce && (
              <p class={`change-line change-${change.nonce}`}>
                <Label text={t(`compare.changes.nonce.${change.nonce}`)} added={change.nonce === 'added'} />
                <RiskTag findings={risk.nonce} kind="adds" />
              </p>
            )}
            {change.hashesAdded && (
              <div class="change-line change-added">
                <Label text={t('compare.changes.hashesAdded')} added />
                <Chips sources={change.hashesAdded} audience={audience} content={content} risks={risk.introduced} />
              </div>
            )}
            {change.hashesRemoved && (
              <div class="change-line change-removed">
                <Label text={t('compare.changes.hashesRemoved')} added={false} />
                <Chips sources={change.hashesRemoved} audience={audience} content={content} removed risks={risk.fixed} />
              </div>
            )}
          </>
        )}
        {via}
      </td>
    </tr>
  );
}

function OtherRow({ d, content }: { d: DirectiveDiff; content: ContentBundle }) {
  const t = useT();
  const added = d.values.filter((v) => v.status === 'added').map((v) => v.raw);
  const removed = d.values.filter((v) => v.status === 'removed').map((v) => v.raw);
  const values = (list: string[]) => list.map((raw) => <code key={raw} class={`tok ${highlightClass(expr(raw))}`}>{raw}</code>);
  return (
    <tr>
      <th scope="row">
        {content.directives[d.name]?.title ?? d.name}
        <code class="rule-name">{d.name}</code>
      </th>
      <td>
        {d.status === 'added' && <span class="change-label">{t('compare.changes.ruleAdded')}</span>}
        {d.status === 'removed' && <span class="change-label">{t('compare.changes.ruleRemoved')}</span>}
        {d.status !== 'removed' && added.length > 0 && (
          <p class="change-line change-added">
            {d.status === 'changed' && <Label text={t('compare.changes.valuesAdded')} added />} {values(added)}
          </p>
        )}
        {d.status === 'changed' && removed.length > 0 && (
          <p class="change-line change-removed">
            <Label text={t('compare.changes.valuesRemoved')} added={false} /> {values(removed)}
          </p>
        )}
      </td>
    </tr>
  );
}

/** Notices that say what is expected rather than a change to look at. */
const QUIET = new Set<PolicyNotice>(['bothReportOnly', 'nonceChanged']);

interface Props {
  pair: PolicyDiff;
  /** For the findings the change fixes or brings. */
  comparison: Pick<Comparison, 'fixed' | 'introduced' | 'origin'>;
  audience: Audience;
  content: ContentBundle;
}

/** What a change does, in plain words: per kind of content, then the other rules. */
export function ChangesView({ pair, comparison, audience, content }: Props) {
  const t = useT();
  const { notices, loads, others } = changeSummary(pair);
  const risks = changeRisks(comparison, pair, loads.map((l) => l.change));

  return (
    <div class="changes">
      {notices.map((notice) => (
        <p key={notice} class={`notice${QUIET.has(notice) ? ' notice-quiet' : ''}`}>
          {t(`compare.notice.${notice}`)}
        </p>
      ))}
      {pair.effective.length === 0 && others.length === 0 && <p>{t('compare.changes.nothing')}</p>}
      {loads.length > 0 && (
        <table class="allow-map change-map">
          <caption class="visually-hidden">{t('compare.changes.loadsTitle')}</caption>
          <tbody>
            {loads.map(({ change, types }, i) => (
              <ChangeRow
                key={change.type}
                change={change}
                risk={risks[i]!}
                label={types.map((type) => t(`resources.${type}`)).join(', ')}
                audience={audience}
                content={content}
              />
            ))}
          </tbody>
        </table>
      )}
      {others.length > 0 && (
        <>
          <h3>{t('compare.changes.other')}</h3>
          <table class="allow-map change-map">
            <caption class="visually-hidden">{t('compare.changes.other')}</caption>
            <tbody>
              {others.map((d) => (
                <OtherRow key={d.name} d={d} content={content} />
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
