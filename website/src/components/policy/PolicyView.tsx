import { Fragment } from 'preact';
import { useState } from 'preact/hooks';
import type { ContentBundle } from '@csp-explained/core/explanations';
import { issueLevel, sourceTone, sourceToneIn, type Directive, type ParseIssue, type Policy, type SourceExpression } from '@csp-explained/core/csp';
import type { Translate } from '../../i18n';
import { useT } from '../ui/i18n';
import './policy-view.css';

export interface Selection {
  policyIndex: number;
  directiveIndex: number;
  /** Undefined when the directive name itself is selected. */
  valueIndex?: number;
}

/** The highlight of a value on its own: its tone (`sourceTone` in the core) as a class. */
export const highlightClass = (v: SourceExpression): string => `hl-${sourceTone(v)}`;

/** The highlight of `v` within `d`: faded when browsers skip it there, whatever its kind. */
export const valueTone = (d: Directive, v: SourceExpression): string => `hl-${sourceToneIn(d, v)}`;

/**
 * What the highlight says without its colour, read after the value by screen readers ("'unsafe-inline', risky").
 * Empty for the colours that only tell the kind of value apart.
 */
export function valueNote(t: Translate, highlight: string): string {
  if (highlight === 'hl-ignored') return t('policyView.ignored');
  if (highlight === 'hl-unsafe') return t('policyView.risky');
  if (highlight === 'hl-invalid') return t('policyView.invalid');
  return '';
}

/** A short spoken note, after a pause, that sighted readers get from the look of the part. */
export function SpokenNote({ text }: { text: string }) {
  return text ? <span class="visually-hidden">, {text}</span> : null;
}

interface Props {
  policy: Policy;
  policyIndex: number;
  issues: ParseIssue[];
  docs: ContentBundle['directives'];
  selection: Selection | undefined;
  onSelect: (s: Selection) => void;
  /** Highlights only the values it returns true for (the builder's additions); all of them by default. */
  highlighted?: (d: Directive, v: SourceExpression) => boolean;
}

/** How to move through the policy with the keyboard: shown while it has the keyboard focus (policy-view.css). */
export function PolicyKeysHint() {
  const t = useT();
  return (
    <p class="muted policy-keys" aria-hidden="true">
      {t('policyView.keys')}
    </p>
  );
}

/** The policy, one directive per line, every token clickable, annotated with a plain title in the margin. */
export function PolicyView({ policy, policyIndex, issues, docs, selection, onSelect, highlighted }: Props) {
  const t = useT();
  const isSelected = (d: number, v?: number) =>
    selection?.policyIndex === policyIndex && selection.directiveIndex === d && selection.valueIndex === v;

  // The issues on the directive or one of its values. Notes (report-uri, outdated but right to keep) get a neutral
  // mark, so it doesn't read as something wrong.
  const issuesOn = (d: Directive) =>
    issues.filter((i) => i.policyIndex === policyIndex && i.span && i.span.start >= d.span.start && i.span.end <= d.span.end);
  const flagged = (d: Directive) => issuesOn(d).some((i) => issueLevel(i) === 'check');
  const noted = (d: Directive) => !flagged(d) && issuesOn(d).length > 0;

  // Struck through or flagged in the margin, which screen readers skip: said on the directive's name instead.
  const directiveNote = (d: Directive) =>
    [
      d.duplicate ? t('policyView.repeated') : !d.known ? t('policyView.unknown') : '',
      flagged(d) ? t('policyView.flagged') : noted(d) ? t('policyView.noted') : '',
    ]
      .filter(Boolean)
      .join(', ');

  // One Tab stop for the whole policy (WAI-ARIA roving tabindex): the arrow keys move between its parts, Enter
  // explains one, and Tab goes on to the explanation instead of through every part.
  const [focused, setFocused] = useState<string>();
  const keyOf = (d: number, v?: number) => (v === undefined ? `${d}` : `${d}.${v}`);
  const keys = policy.directives.flatMap((d, di) => [keyOf(di), ...d.values.map((_, vi) => keyOf(di, vi))]);
  const selectedKey = selection?.policyIndex === policyIndex ? keyOf(selection.directiveIndex, selection.valueIndex) : undefined;
  const tabStop = [focused, selectedKey].find((k) => k !== undefined && keys.includes(k)) ?? keys[0];

  const onKeyDown = (e: KeyboardEvent) => {
    const parts = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button.tok')];
    const index = parts.indexOf(e.target as HTMLElement);
    if (index < 0) return;
    // Up and Down go to the name of the line above or below.
    const line = (step: number) => {
      const lines = [...(e.currentTarget as HTMLElement).children];
      const at = lines.indexOf((e.target as HTMLElement).closest('li')!);
      return parts.indexOf(lines[Math.min(Math.max(at + step, 0), lines.length - 1)]!.querySelector<HTMLElement>('button.tok')!);
    };
    const next =
      e.key === 'ArrowRight' ? Math.min(index + 1, parts.length - 1)
      : e.key === 'ArrowLeft' ? Math.max(index - 1, 0)
      : e.key === 'ArrowDown' ? line(1)
      : e.key === 'ArrowUp' ? line(-1)
      : e.key === 'Home' ? 0
      : e.key === 'End' ? parts.length - 1
      : -1;
    if (next < 0) return;
    e.preventDefault();
    parts[next]!.focus();
  };

  const ruleName = (d: Directive, di: number) => (
    <button
      type="button"
      class="tok tok-directive"
      tabIndex={tabStop === keyOf(di) ? 0 : -1}
      onFocus={() => setFocused(keyOf(di))}
      aria-pressed={isSelected(di)}
      onClick={() => onSelect({ policyIndex, directiveIndex: di })}
    >
      {d.name}
      <SpokenNote text={directiveNote(d)} />
    </button>
  );

  return (
    <ol
      class="policy"
      aria-label={t('policyView.label', { policy: t('analyzer.policy', { index: policyIndex + 1 }) })}
      onKeyDown={onKeyDown}
    >
      {policy.directives.map((d, di) => (
        <li key={di} class={`line${d.duplicate || !d.known ? ' line-ignored' : ''}`}>
          <span class="margin-note" aria-hidden="true">
            {docs[d.name]?.title ?? '?'}
            {flagged(d) && <span class="flag" title={t('issues.title')}>!</span>}
            {noted(d) && <span class="flag flag-note" title={t('issues.title')}>i</span>}
          </span>
          <code class="tokens">
            {/* A rule without values keeps its semicolon on its line too. */}
            {d.values.length === 0 ? (
              <span class="tok-end">
                {ruleName(d, di)}
                <span class="semi">;</span>
              </span>
            ) : (
              ruleName(d, di)
            )}
            {d.values.map((v, vi) => {
              const shown = !highlighted || highlighted(d, v);
              const hl = !shown ? 'hl-none' : highlighted ? highlightClass(v) : valueTone(d, v);
              // In the builder the highlight means "added for your site or tools", whatever the kind of value.
              const note = highlighted ? (shown ? t('policyView.added') : '') : valueNote(t, hl);
              const token = (
                <button
                  type="button"
                  class={`tok ${hl}`}
                  tabIndex={tabStop === keyOf(di, vi) ? 0 : -1}
                  onFocus={() => setFocused(keyOf(di, vi))}
                  aria-pressed={isSelected(di, vi)}
                  onClick={() => onSelect({ policyIndex, directiveIndex: di, valueIndex: vi })}
                >
                  {v.raw}
                  <SpokenNote text={note} />
                </button>
              );
              return (
                <Fragment key={vi}>
                  {' '}
                  {/* The last value keeps the semicolon on its line, rather than leaving it alone on the next. */}
                  {vi === d.values.length - 1 ? (
                    <span class="tok-end">
                      {token}
                      <span class="semi">;</span>
                    </span>
                  ) : (
                    token
                  )}
                </Fragment>
              );
            })}
          </code>
        </li>
      ))}
    </ol>
  );
}
