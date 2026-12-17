import { explainSource, type ContentBundle } from '@csp-explained/core/explanations';
import { EFFECTIVE_DIRECTIVE, type ResourceType, findDirective, resolve, checkResource, ignoredSources, sourceApplies, type Audience, type Policy } from '@csp-explained/core/csp';
import { behaviourFindings, type SecurityFinding } from '@csp-explained/core';
import { highlightClass } from '../policy/PolicyView';
import { RiskTag } from '../policy/RiskTag';
import { useT } from '../ui/i18n';

const LOADED: ResourceType[] = ['script', 'style', 'img', 'font', 'connect', 'frame', 'media', 'worker', 'object', 'form', 'base'];
const BEHAVIOURS: ResourceType[] = ['inline-script', 'inline-handler', 'eval', 'inline-style'];

interface Props {
  policy: Policy;
  origin: string;
  audience: Audience;
  content: ContentBundle;
  /** The security review's findings, and the position of this policy among those pasted. */
  findings: SecurityFinding[];
  policyIndex: number;
}

/** For each kind of content, where the browser accepts it from, in plain words. */
export function AllowMap({ policy, origin, audience, content, findings, policyIndex }: Props) {
  const t = useT();
  return (
    <table class="allow-map">
      <caption class="visually-hidden">{t('map.title')}</caption>
      <tbody>
        {LOADED.map((type) => {
          const { governing } = resolve(policy, EFFECTIVE_DIRECTIVE[type]);
          const values = governing ? governing.values.filter((v) => sourceApplies(v, type)) : [];
          const none = governing && (values.length === 0 || values.every((v) => v.value === "'none'"));
          const ignored = governing ? ignoredSources(governing, type) : [];
          // A report-only policy blocks nothing: what it disallows would be blocked once enforced.
          return (
            <tr key={type}>
              <th scope="row">{t(`resources.${type}`)}</th>
              <td>
                {!governing ? (
                  <span class="verdict-unrestricted">{t('map.notRestricted')}</span>
                ) : none ? (
                  <span class="verdict-none">{t(policy.reportOnly ? 'map.wouldBe.nothing' : 'map.nothing')}</span>
                ) : (
                  <ul class="chips">
                    {values.map((v, i) =>
                      ignored.includes(v) ? (
                        <li key={i} class="chip-ignored">
                          <code class={`tok ${highlightClass(v)}`}>{v.raw}</code>
                          <span class="chip-note">{t('map.ignored')}</span>
                        </li>
                      ) : (
                        <li key={i}>
                          <code class={`tok ${highlightClass(v)}`}>{v.raw}</code>
                          {audience === 'simple' && v.kind !== 'host' && (
                            <span class="chip-note">{explainSource(content, v)?.title}</span>
                          )}
                        </li>
                      ),
                    )}
                  </ul>
                )}
              </td>
              <td class="via"><span class="via-text">{governing && <Via name={governing.name} />}</span></td>
            </tr>
          );
        })}
        <EmbedRow policy={policy} audience={audience} content={content} />
        {BEHAVIOURS.map((type) => {
          const r = checkResource(policy, type, undefined, origin);
          return (
            <tr key={type}>
              <th scope="row">{t(`resources.${type}`)}</th>
              <td>
                {/* A fact, in plain ink: whether it is a risk is the review's to say, in the tag. */}
                <span class="verdict">{t(policy.reportOnly && r.verdict !== 'allowed' ? `map.wouldBe.${r.verdict}` : `map.verdict.${r.verdict}`)}</span>
                <RiskTag findings={behaviourFindings(findings, policy, policyIndex, type, origin)} kind="has" />
              </td>
              <td class="via"><span class="via-text">{r.directive && <Via name={r.directive.name} />}</span></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/**
 * Which websites may show this one in a frame (frame-ancestors): the other way round from the rows above, and a
 * question non-technical readers ask. Browsers ignore it in a <meta> tag.
 */
function EmbedRow({ policy, audience, content }: Pick<Props, 'policy' | 'audience' | 'content'>) {
  const t = useT();
  const inMeta = policy.origin === 'meta';
  const d = inMeta ? undefined : findDirective(policy, 'frame-ancestors');
  const none = d && (d.values.length === 0 || d.values.every((v) => v.value === "'none'"));
  return (
    <tr>
      <th scope="row">{t('map.embed.label')}</th>
      <td>
        {!d ? (
          <span class="verdict-unrestricted">{t('map.embed.anyone')}</span>
        ) : none ? (
          <span class="verdict-none">{t(policy.reportOnly ? 'map.wouldBe.embedNone' : 'map.embed.none')}</span>
        ) : (
          <ul class="chips">
            {d.values.map((v, i) => (
              <li key={i}>
                <code class={`tok ${highlightClass(v)}`}>{v.raw}</code>
                {audience === 'simple' && v.kind !== 'host' && <span class="chip-note">{explainSource(content, v)?.title}</span>}
              </li>
            ))}
          </ul>
        )}
      </td>
      <td class="via"><span class="via-text">{inMeta ? t('map.embed.ignoredInMeta') : d && <Via name={d.name} />}</span></td>
    </tr>
  );
}

/**
 * "uses the script-src rule": it may wrap between words where the column is narrow, the rule's name staying whole
 * rather than breaking at its hyphen.
 */
function Via({ name }: { name: string }) {
  const t = useT();
  const [before, after] = t('map.via', { directive: '\u0000' }).split('\u0000');
  return (
    <>
      {before}
      <span class="rule-ref">{name}</span>
      {after}
    </>
  );
}
