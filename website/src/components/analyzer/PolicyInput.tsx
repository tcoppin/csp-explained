import { useEffect, useRef } from 'preact/hooks';
import { localePath, type Translate } from '../../i18n';
import type { ParseResult, Policy } from '@csp-explained/core/csp';
import { track } from '../../scripts/track';
import { useT } from '../ui/i18n';
import { SiteField } from '../policy/SiteField';
import { Rich } from '../ui/Rich';
import { useCopy } from '../ui/useCopy';

/** Why nothing could be analysed: a pasted console error gets its own explanation. */
function emptyMessage(t: Translate, issues: ParseResult['issues']): string {
  const violation = issues.find((i) => i.code === 'violation-message');
  if (!violation) return t('issues.empty-input');
  return violation.directive ? t('issues.violation-message', { directive: violation.directive }) : t('issues.violation-message-unnamed');
}

interface EditorProps {
  input: string;
  parsed: ParseResult;
  hasPolicy: boolean;
  /** Console messages were pasted, and are explained below the editor. */
  explained: boolean;
  site: string;
  /** Text typed or pasted by the visitor; `collapse` folds the editor to show the analysis. */
  onType: (text: string, collapse: boolean) => void;
  onExample: () => void;
  onSite: (site: string) => void;
  onDone: () => void;
}

/** Where the visitor pastes their policy (and, optionally, their site's address). */
export function PolicyEditor({ input, parsed, hasPolicy, explained, site, onType, onExample, onSite, onDone }: EditorProps) {
  const t = useT();
  return (
    <>
      <h1 id="input-title">
        <label for="policy-input">{t('analyzer.inputLabel')}</label>
      </h1>
      {!hasPolicy && <p class="promise">{t('analyzer.whatYouGet')}</p>}
      <textarea
        id="policy-input"
        class="code"
        rows={hasPolicy ? 4 : 5}
        spellcheck={false}
        autocomplete="off"
        placeholder={t('analyzer.placeholder')}
        value={input}
        onInput={(e) => onType(e.currentTarget.value, false)}
        onPaste={(e) => {
          // A paste is a complete policy: show the analysis right away.
          const text = e.clipboardData?.getData('text') ?? '';
          if (text.trim() && !input.trim()) {
            e.preventDefault();
            onType(text, true);
          }
        }}
      />
      <p class="muted format-hint">{t('analyzer.inputHint')}</p>
      <div class="input-actions">
        {hasPolicy ? (
          <button type="button" class="button" onClick={onDone}>
            {t('analyzer.hideEditor')}
          </button>
        ) : (
          <button type="button" class="button quiet" onClick={() => {
              track('example');
              onExample();
            }}>
            {t('analyzer.example')}
          </button>
        )}
      </div>
      <SiteField site={site} onSite={onSite} />
      {!hasPolicy &&
        input.trim() !== '' &&
        (parsed.issues.some((i) => i.code === 'no-policy-found') ? (
          <p class="issue"><Rich msg={parsed.issues.some((i) => i.code === 'html-without-policy') ? 'analyzer.noPolicyHtml' : 'analyzer.noPolicyFound'} /></p>
        ) : explained ? (
          <p class="issue">{t('violations.lead')}</p>
        ) : (
          <p class="issue">{emptyMessage(t, parsed.issues)}</p>
        ))}
    </>
  );
}

/** Before a policy is in: the other ways to start, for visitors who don't have one to paste. */
export function OtherStarts() {
  const t = useT();
  const starts = [
    { lead: t('analyzer.noPolicy'), key: 'find', href: '/find-my-csp' },
    { lead: t('analyzer.noPolicyYet'), key: 'build', href: '/build' },
    { lead: t('analyzer.haveReports'), key: 'reports', href: '/reports' },
  ];
  return (
    <section class="other-starts" aria-labelledby="other-starts-title">
      <h2 id="other-starts-title">{t('analyzer.otherStarts')}</h2>
      <ul>
        {starts.map((s) => (
          <li key={s.key}>
            <p class="muted">{s.lead}</p>
            <a href={localePath(t.locale, s.href)}>{t(`site.nav.${s.key}`)}</a>
            <p>{t(`site.nav.desc.${s.key}`)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

interface SummaryProps {
  parsed: ParseResult;
  /** The policy shown in the views. */
  policy: Policy | undefined;
  onEdit: () => void;
  onClear: () => void;
  /** The builder, opened on this policy and its tools. */
  buildHref: string;
  /** The comparator, with this policy as the one before. */
  compareHref: string;
}

/** The folded editor: what was found, and the actions on it. */
export function PolicySummary({ parsed, policy, onEdit, onClear, buildHref, compareHref }: SummaryProps) {
  const t = useT();
  const { copied: shared, copy } = useCopy();
  const ruleCount = parsed.policies.reduce((n, p) => n + p.directives.length, 0);
  // Phones: the builder and Clear go in a More menu, closed by a click elsewhere or Escape.
  const more = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: Event) => {
      const el = more.current;
      if (!el?.open) return;
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !el.contains(e.target as Node)) el.open = false;
    };
    document.addEventListener('click', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', close);
    };
  }, []);
  return (
    <>
      <h1 id="input-title" tabIndex={-1}>
        {t('analyzer.yourPolicy')}
      </h1>
      <div class="summary-bar">
        <p class="summary">
          {parsed.policies.length > 1 ? (
            <span class="badge">{t('analyzer.policiesShort', { count: parsed.policies.length })}</span>
          ) : (
            <span class={policy?.reportOnly ? 'badge badge-report' : 'badge'}>
              {policy?.reportOnly ? t('analyzer.reportOnly') : t('analyzer.enforced')}
            </span>
          )}
          <span>{t('analyzer.rules', { count: ruleCount })}</span>
          {policy?.origin === 'header' && <span class="muted">{t('analyzer.fromHeader')}</span>}
          {policy?.origin === 'meta' && <span class="muted">{t('analyzer.fromMeta')}</span>}
        </p>
        <div class="summary-actions">
          <button type="button" class="button quiet" onClick={onEdit}>
            {t('analyzer.edit')}
          </button>
          <button type="button" class="button quiet" onClick={() => copy(location.href)} title={t('analyzer.shareHint')}>
            {shared ? (
              t('analyzer.shared')
            ) : (
              <>
                <span class="long-label">{t('analyzer.share')}</span>
                <span class="short-label" aria-hidden="true">
                  {t('analyzer.shareShort')}
                </span>
              </>
            )}
          </button>
          <a class="button quiet wide-only" href={buildHref}>
            {t('analyzer.build')}
          </a>
          <a class="button quiet wide-only" href={compareHref}>
            {t('analyzer.compare')}
          </a>
          <button type="button" class="button quiet wide-only" onClick={onClear}>
            {t('analyzer.clear')}
          </button>
          <details class="more" ref={more}>
            <summary class="button quiet">{t('analyzer.more')}</summary>
            <div class="more-menu">
              <a href={buildHref}>{t('analyzer.build')}</a>
              <a href={compareHref}>{t('analyzer.compare')}</a>
              <button type="button" onClick={onClear}>
                {t('analyzer.clear')}
              </button>
            </div>
          </details>
        </div>
      </div>
    </>
  );
}
