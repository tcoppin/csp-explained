import { explainSource, type ContentBundle } from '@csp-explained/core/explanations';
import { changeSummary, classify, type DirectiveDiff, type EffectiveChange, type PolicyDiff, type PolicyNotice, type Audience } from '@csp-explained/core/csp';
import { highlightClass } from '../policy/PolicyView';
import { useT } from '../ui/i18n';

const expr = (raw: string) => classify(raw, { start: 0, end: raw.length });

/** Sources as highlighted chips, with what each means for everyone (hosts speak for themselves). */
function Chips({ sources, audience, content, removed }: { sources: string[]; audience: Audience; content: ContentBundle; removed?: boolean }) {
  return (
    <ul class="chips">
      {sources.map((raw) => {
        const v = expr(raw);
        return (
          <li key={raw}>
            <code class={removed ? 'tok' : `tok ${highlightClass(v)}`}>{raw}</code>
            {audience === 'simple' && v.kind !== 'host' && <span class="chip-note">{explainSource(content, v)?.title}</span>}
          </li>
        );
      })}
    </ul>
  );
}

function ChangeRow({ change, label, audience, content }: { change: EffectiveChange; label: string; audience: Audience; content: ContentBundle }) {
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
          <span class={`verdict verdict-${change.verdictAfter}`}>{t(`map.verdict.${change.verdictAfter}`)}</span>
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
                <span class="change-label">{t(change.before ? 'compare.changes.newlyAllowed' : 'compare.changes.nowRestricted')}</span>
                <Chips sources={change.added} audience={audience} content={content} />
              </div>
            )}
            {change.removed.length > 0 && (
              <div class="change-line change-removed">
                <span class="change-label">{t('compare.changes.noLongerAllowed')}</span>
                <Chips sources={change.removed} audience={audience} content={content} removed />
              </div>
            )}
            {change.nonce && (
              <p class={`change-line change-${change.nonce}`}>
                <span class="change-label">{t(`compare.changes.nonce.${change.nonce}`)}</span>
              </p>
            )}
            {change.hashesAdded && (
              <div class="change-line change-added">
                <span class="change-label">{t('compare.changes.hashesAdded')}</span>
                <Chips sources={change.hashesAdded} audience={audience} content={content} />
              </div>
            )}
            {change.hashesRemoved && (
              <div class="change-line change-removed">
                <span class="change-label">{t('compare.changes.hashesRemoved')}</span>
                <Chips sources={change.hashesRemoved} audience={audience} content={content} removed />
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
            {d.status === 'changed' && <span class="change-label">{t('compare.changes.valuesAdded')}</span>} {values(added)}
          </p>
        )}
        {d.status === 'changed' && removed.length > 0 && (
          <p class="change-line change-removed">
            <span class="change-label">{t('compare.changes.valuesRemoved')}</span> {values(removed)}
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
  audience: Audience;
  content: ContentBundle;
}

/** What a change does, in plain words: per kind of content, then the other rules. */
export function ChangesView({ pair, audience, content }: Props) {
  const t = useT();
  const { notices, loads, others } = changeSummary(pair);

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
            {loads.map(({ change, types }) => (
              <ChangeRow
                key={change.type}
                change={change}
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
