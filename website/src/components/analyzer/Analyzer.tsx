import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { EXAMPLE_POLICY } from '../../config';
import { localePath, translator, type Locale } from '../../i18n';
import { analyze, DEFAULT_ORIGIN, selectionsOf, type VendorSelection, explainViolations } from '@csp-explained/core';
import { formerAddresses, toolsInPolicy } from '@csp-explained/core/catalogue';
import type { ContentBundle } from '@csp-explained/core/explanations';
import { type Audience, type ParseResult, requiresTrustedTypes, resolve, distinctIssues, issueLevel } from '@csp-explained/core/csp';
import { DEFAULT_EXPORT, type ExportOptions } from '../../lib/reports/export';
import { risksToCheck, riskText, toolNote } from '@csp-explained/core/reports';
import { track } from '../../scripts/track';
import { AllowMap } from './AllowMap';
import { issueText } from '@csp-explained/core/reports';
import { Explanation, explanationSummary } from '../policy/Explanation';
import { FindingList } from '../policy/FindingList';
import { HashFix, offersHashes } from '../policy/HashTool';
import { I18n, useT } from '../ui/i18n';
import { OtherStarts, PolicyEditor, PolicySummary } from './PolicyInput';
import { PolicyKeysHint, PolicyView, type Selection } from '../policy/PolicyView';
import { loadRecent, loadRecentOn, keepsRecent, newRecentId, saveRecent, saveRecentOn, upsertRecent, type RecentAnalysis } from '../policy/recent';
import { RecentAnalyses } from './RecentAnalyses';
import { Rich } from '../ui/Rich';
import { ReportPanel } from './ReportPanel';
import { Segmented } from '../ui/Segmented';
import { encodeCompareState } from '../policy/compare-state';
import { decodeState, encodeState, loadAudience, saveAudience, toOrigin, VIEWS, type View } from '../policy/state';
import { TabList, tabPanelProps } from '../ui/Tabs';
import { TrustedTypesNote } from '../policy/TrustedTypesNote';
import { VendorChecker } from './VendorChecker';
import { ViolationList } from '../policy/ViolationList';
// Shared view styles first, so the analyzer's own rules win when they tie
import '../ui/panels.css';
import '../policy/results.css';
import './analyzer.css';

const AUDIENCES: Audience[] = ['simple', 'developer', 'security'];
/** Phone-sized screens, as in analyzer.css. */
const NARROW = '(max-width: 40rem)';

/** Smooth scrolling, unless the visitor asked their system for less motion. */
const motion = (): ScrollBehavior => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

/** Small segmented control to pick between several policies (header + meta, comma-separated…). */
function PolicySwitch({ parsed, value, onChange }: { parsed: ParseResult; value: number; onChange: (i: number) => void }) {
  const t = useT();
  if (parsed.policies.length < 2) return null;
  return (
    <Segmented
      class="segmented"
      label={t('analyzer.policies', { count: parsed.policies.length })}
      items={parsed.policies.map((p, i) => ({
        id: i,
        label: t('analyzer.policy', { index: i + 1 }) + (p.reportOnly ? ` (${t('analyzer.reportOnlyShort')})` : ''),
      }))}
      value={value}
      onChange={onChange}
    />
  );
}

interface Props {
  content: ContentBundle;
  locale: Locale;
}

export default function Analyzer({ content, locale }: Props) {
  const t = useMemo(() => translator(locale), [locale]);
  const [input, setInput] = useState('');
  const [editing, setEditing] = useState(true);
  const [site, setSite] = useState('');
  const [audience, setAudience] = useState<Audience>('simple');
  const [view, setView] = useState<View>('read');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [selectedVendors, setSelectedVendors] = useState<Record<string, string[]>>({});
  const [selection, setSelection] = useState<Selection | undefined>();
  const [policyIndex, setPolicyIndex] = useState(0);
  // The hashes offer under 'unsafe-inline' starts open when a security finding led there.
  const [hashesOpen, setHashesOpen] = useState(false);
  // What a saved report includes, for this visit only.
  const [exportOptions, setExportOptions] = useState<ExportOptions>(DEFAULT_EXPORT);
  // Usage counts: was the text typed or pasted by the visitor, and was that counted already?
  const typed = useRef(false);
  const counted = useRef(false);
  const countedError = useRef(false);
  // Recent analyses kept in this browser; the entry the current analysis updates, once it has one.
  const [recent, setRecent] = useState<RecentAnalysis[]>([]);
  // Off until the visitor turns it on: nothing is stored before they ask.
  const [recentOn, setRecentOn] = useState(false);
  const recentId = useRef<string | undefined>(undefined);

  // Restore from the link and from the remembered audience once, in the browser.
  useEffect(() => {
    const s = decodeState(location.hash);
    setAudience(s.audience ?? loadAudience());
    const on = loadRecentOn();
    setRecentOn(on);
    setRecent(on ? loadRecent() : []);
    // Text typed or pasted before hydration would otherwise be wiped.
    const early = (document.getElementById('policy-input') as HTMLTextAreaElement | null)?.value;
    if (s.policy) {
      setInput(s.policy);
      setEditing(false);
      track('shared');
    } else if (early) {
      setInput(early);
      typed.current = true;
    }
    if (s.site) setSite(s.site);
    if (s.vendors) setSelectedVendors(s.vendors);
    if (s.view) setView(s.view);
  }, []);

  // Keep the fragment in sync so the address bar is always a shareable link.
  useEffect(() => {
    const hash = encodeState({ policy: input, site, vendors: selectedVendors, view, audience });
    history.replaceState(null, '', hash ? `#${hash}` : location.pathname);
  }, [input, site, selectedVendors, view, audience]);

  const selections: VendorSelection[] = useMemo(() => selectionsOf(content.vendors, selectedVendors), [content.vendors, selectedVendors]);

  const origin = toOrigin(site) ?? DEFAULT_ORIGIN;
  const analysis = useMemo(() => analyze(input, selections, origin), [input, selections, origin]);
  // Addresses a tool's documentation no longer lists: worth checking whatever tools were picked.
  const former = useMemo(() => formerAddresses(analysis.parsed, content.vendors), [analysis.parsed, content.vendors]);
  // The tools the policy seems set up for, offered while none is picked.
  const guessed = useMemo(() => toolsInPolicy(analysis.parsed, content.vendors), [analysis.parsed, content.vendors]);
  const { parsed } = analysis;
  const hasPolicy = input.trim() !== '' && parsed.policies.some((p) => p.directives.length > 0);
  const showEditor = !hasPolicy || editing;
  const currentIndex = Math.min(policyIndex, Math.max(parsed.policies.length - 1, 0));
  const policy = parsed.policies[currentIndex];
  // Console messages pasted in place of a policy: explained one by one.
  const violations = useMemo(
    () => (!hasPolicy && parsed.issues.some((i) => i.code === 'violation-message') ? explainViolations(input, content.vendors) : { items: [], lines: [], fixed: [] }),
    [hasPolicy, parsed, input, content.vendors],
  );

  // Select the first directive whenever the policy changes shape, or another policy is shown.
  const activeSelection =
    selection && selection.policyIndex === currentIndex && policy?.directives[selection.directiveIndex]
      ? selection
      : policy && policy.directives.length > 0
        ? { policyIndex: currentIndex, directiveIndex: 0 }
        : undefined;

  // Count one analysis of the visitor's own policy per page load, once they stop typing.
  useEffect(() => {
    if (counted.current || !typed.current || !hasPolicy || input === EXAMPLE_POLICY) return;
    const timer = setTimeout(() => {
      counted.current = true;
      track('analyze');
    }, 1500);
    return () => clearTimeout(timer);
  }, [input, hasPolicy]);

  // Count one explained console message per page load, the same way (never the message itself).
  useEffect(() => {
    if (countedError.current || !typed.current || violations.items.length === 0) return;
    const timer = setTimeout(() => {
      countedError.current = true;
      track('explain-error');
    }, 1500);
    return () => clearTimeout(timer);
  }, [violations]);

  // Keep this analysis in the history once it settles: one entry per analysis, updated as it changes.
  useEffect(() => {
    if (!recentOn || !hasPolicy || input === EXAMPLE_POLICY || !keepsRecent(input)) return;
    const timer = setTimeout(() => {
      recentId.current ??= newRecentId();
      const entry = { id: recentId.current, policy: input, site, vendors: selectedVendors, view, audience, savedAt: Date.now() };
      // Read storage again: another tab may have changed it.
      const next = upsertRecent(loadRecent(), entry);
      saveRecent(next);
      setRecent(next);
    }, 1000);
    return () => clearTimeout(timer);
  }, [input, site, selectedVendors, view, audience, hasPolicy, recentOn]);

  const reopen = (e: RecentAnalysis) => {
    recentId.current = e.id;
    setInput(e.policy);
    setSite(e.site);
    setSelectedVendors(e.vendors);
    setView(e.view);
    setAudience(e.audience);
    setSelection(undefined);
    setPolicyIndex(0);
    setEditing(false);
  };

  const forget = (id?: string) => {
    const next = id ? loadRecent().filter((e) => e.id !== id) : [];
    saveRecent(next);
    setRecent(next);
    if (!id || recentId.current === id) recentId.current = undefined;
  };

  const switchRecent = (on: boolean) => {
    saveRecentOn(on);
    setRecentOn(on);
    if (!on) {
      setRecent([]);
      recentId.current = undefined;
    }
  };

  const setPolicy = (text: string, collapse: boolean) => {
    setInput(text);
    setSelection(undefined);
    setPolicyIndex(0);
    if (collapse) setEditing(false);
  };

  /** Switches view from a button inside a panel, bringing the tabs back into sight. */
  const goTo = (v: View) => {
    setView(v);
    setSheetOpen(false);
    const toolbar = document.querySelector('.workspace');
    if (toolbar && toolbar.getBoundingClientRect().top < 0) {
      toolbar.scrollIntoView({ behavior: motion(), block: 'start' });
    }
  };

  /** From a security finding: select 'unsafe-inline' in the directive that decides, with the hashes offer open. */
  const showHashes = (index: number, directive: string) => {
    const p = parsed.policies[index];
    const governing = p && resolve(p, directive).governing;
    if (!p || !governing) return;
    const valueIndex = governing.values.findIndex((v) => v.raw.toLowerCase() === "'unsafe-inline'");
    setPolicyIndex(index);
    setSelection({ policyIndex: index, directiveIndex: p.directives.indexOf(governing), valueIndex: valueIndex < 0 ? undefined : valueIndex });
    setHashesOpen(true);
    goTo('read');
    setSheetOpen(true);
  };

  /** The close button goes away with the sheet: the focus goes back to the part it explained. */
  const closeSheet = () => {
    setSheetOpen(false);
    document.querySelector<HTMLElement>('.policy .tok[aria-pressed="true"]')?.focus();
  };

  /** The status under the views takes keyboard and screen reader users to the list too, not only the eyes. */
  const toThingsToCheck = () => {
    const heading = document.getElementById('things-to-check');
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ behavior: motion() });
  };

  /** From "Things to check": the security review, without changing the reader the visitor chose for next time. */
  const showSecurityReview = () => {
    setAudience('security');
    goTo('report');
  };

  const chooseAudience = (a: Audience) => {
    setAudience(a);
    saveAudience(a);
  };


  // 'unsafe-inline' selected where hashes could replace it.
  const selectedDirective = activeSelection && policy?.directives[activeSelection.directiveIndex];
  const selectedValue = selectedDirective && activeSelection?.valueIndex !== undefined ? selectedDirective.values[activeSelection.valueIndex] : undefined;
  const hashOffer = selectedDirective && selectedValue?.raw.toLowerCase() === "'unsafe-inline'" && offersHashes(selectedDirective.name) ? selectedDirective.name : undefined;

  const issues = distinctIssues(parsed.issues.filter((i) => i.code !== 'empty-input'));
  // Weaknesses are things to check for every reader, not only in the security review.
  const risks = risksToCheck(analysis.findings);
  // Checks before notes (report-uri: outdated but right to keep), and only checks count as things to check.
  const listed = [...issues].sort((a, b) => (issueLevel(a) === issueLevel(b) ? 0 : issueLevel(a) === 'check' ? -1 : 1));
  const toCheck = issues.filter((i) => issueLevel(i) === 'check').length + risks.length + former.length;
  const blocked = analysis.vendors.filter((v) => v.verdict === 'blocked').length;
  const nonce = analysis.vendors.filter((v) => v.verdict === 'needs-nonce').length;
  const reported = analysis.vendors.filter((v) => v.reported).length;

  /** A view's status: the full text, and the short form shown in the row of views on phones. */
  const status = (v: View): { tone: 'ok' | 'warn' | 'bad'; text: string; short: string } | null => {
    if (v === 'read' && toCheck > 0) return { tone: 'warn', text: t('views.issues', { count: toCheck }), short: String(toCheck) };
    if (v === 'tools' && analysis.vendors.length > 0) {
      if (blocked > 0) return { tone: 'bad', text: t('views.blocked', { count: blocked }), short: String(blocked) };
      if (nonce > 0) return { tone: 'warn', text: t('views.nonce', { count: nonce }), short: String(nonce) };
      if (reported > 0) return { tone: 'warn', text: t('views.reported', { count: reported }), short: String(reported) };
      return { tone: 'ok', text: t('views.allOk'), short: '✓' };
    }
    return null;
  };
  const badge = (v: View) => {
    const s = status(v);
    return (
      s && (
        <span class={`count count-${s.tone}`}>
          <span class="view-full">{s.text}</span>
          <span class="view-short" aria-hidden="true">
            {s.short}
          </span>
        </span>
      )
    );
  };
  // On phones the row of views shows numbers only: the open view's full status goes under it.
  const current = status(view);

  // Pasting, Done, Edit or Clear swap the editor and the summary, taking away the control that had the focus. The
  // focus then goes to the start of what replaced it (the text box, or the "Your policy" heading) instead of the top
  // of the page. It's only moved when it was lost, never taken from somewhere else.
  const shownEditor = useRef(showEditor);
  useLayoutEffect(() => {
    if (shownEditor.current === showEditor) return;
    shownEditor.current = showEditor;
    if (document.activeElement && document.activeElement !== document.body) return;
    document.getElementById(showEditor ? 'policy-input' : 'input-title')?.focus();
  }, [showEditor]);

  // "Pick my tools" in the report takes away the button it was: the focus goes to the tool search, where the visitor
  // was headed, and only when it was lost.
  const pickingTools = useRef(false);
  useLayoutEffect(() => {
    if (!pickingTools.current || view !== 'tools') return;
    pickingTools.current = false;
    if (document.activeElement && document.activeElement !== document.body) return;
    document.querySelector<HTMLInputElement>('.tool-picker input')?.focus();
  }, [view]);

  // On phones the explanation is a sheet over the bottom of the screen, opened by a tap and closed by its button,
  // by Escape, or by moving to another view, editing or clearing. On wider screens it's always beside the policy.
  useEffect(() => {
    if (!sheetOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSheetOpen(false);
    document.addEventListener('keydown', onKey);
    // Keep the tapped part in sight, above the sheet.
    const tok = document.querySelector('.policy .tok[aria-pressed="true"]');
    if (tok && matchMedia(NARROW).matches) window.scrollBy({ top: tok.getBoundingClientRect().top - innerHeight * 0.25, behavior: motion() });
    return () => document.removeEventListener('keydown', onKey);
  }, [sheetOpen, selection]);

  return (
    <I18n.Provider value={t}>
      <div class="analyzer">
        <section class="input-block" aria-labelledby="input-title">
          {showEditor ? (
            <PolicyEditor
              input={input}
              parsed={parsed}
              hasPolicy={hasPolicy}
              explained={violations.items.length > 0}
              site={site}
              onType={(text, collapse) => {
                typed.current = true;
                setPolicy(text, collapse);
              }}
              onExample={() => {
                recentId.current = undefined;
                setPolicy(EXAMPLE_POLICY, true);
              }}
              onSite={setSite}
              onDone={() => setEditing(false)}
            />
          ) : (
            <PolicySummary
              parsed={parsed}
              policy={policy}
              onEdit={() => {
                setEditing(true);
                setSheetOpen(false);
              }}
              buildHref={localePath(locale, `/build#${encodeState({ policy: input, site, vendors: selectedVendors })}`)}
              compareHref={localePath(locale, `/compare#${encodeCompareState({ before: input, after: '', site, vendors: selectedVendors, audience })}`)}
              onClear={() => {
                setSheetOpen(false);
                recentId.current = undefined;
                setPolicy('', false);
                setEditing(true);
                setView('read');
              }}
            />
          )}
        </section>

        {showEditor && input.trim() === '' && (
          <RecentAnalyses
            entries={recent}
            on={recentOn}
            vendors={content.vendors}
            onOpen={reopen}
            onDelete={forget}
            onClearAll={() => forget()}
            onSwitch={switchRecent}
          />
        )}

        {/* Always in the page, so the explanation is announced as it appears. */}
        <p class="visually-hidden" role="status">
          {violations.items.length > 0 && t('violations.announce', { count: violations.items.length })}
        </p>
        {showEditor && !hasPolicy && (violations.items.length > 0 ? <ViolationList explained={violations} /> : <OtherStarts />)}

        {hasPolicy && policy && (
          <section class="workspace" aria-label={t('views.label')}>
            {/* Above every view: what they say the policy blocks, it only reports. */}
            {policy.reportOnly && (
              <p class="report-only-note" role="note">
                <Rich msg="analyzer.reportOnlyNote" />
              </p>
            )}
            <div class="toolbar">
              <TabList
                id="view"
                label={t('views.label')}
                value={view}
                onChange={(v) => {
                  setView(v);
                  setSheetOpen(false);
                }}
                items={VIEWS.map((v) => ({
                  id: v,
                  label: (
                    <>
                      <span class="tab-label">
                        <span class="view-full">{t(`views.${v}`)}</span>
                        <span class="view-short" aria-hidden="true">
                          {t(`views.short.${v}`)}
                        </span>
                      </span>
                      {badge(v)}
                    </>
                  ),
                }))}
              />
              <Segmented
                class="audience"
                label={t('audience.label')}
                items={AUDIENCES.map((a) => ({ id: a, label: t(`audience.${a}`), title: t(`audience.${a}Hint`) }))}
                value={audience}
                onChange={chooseAudience}
              >
                <span class="audience-label" aria-hidden="true">
                  {t('audience.label')}
                </span>
              </Segmented>
            </div>

            {current && (
              <p class="view-status">
                {view === 'read' ? (
                  <button type="button" class={`count count-${current.tone}`} onClick={toThingsToCheck}>
                    {current.text}
                  </button>
                ) : (
                  <span class={`count count-${current.tone}`}>{current.text}</span>
                )}
              </p>
            )}

            {view === 'read' && (
              <div {...tabPanelProps('view', 'read')} class="panel">
                <div class="panel-head">
                  <PolicySwitch parsed={parsed} value={currentIndex} onChange={setPolicyIndex} />
                  <p class="muted">{t('analyzer.clickHint')}</p>
                  <PolicyKeysHint />
                </div>
                <div class="decoded-grid">
                  <PolicyView
                    policy={policy}
                    policyIndex={currentIndex}
                    issues={parsed.issues}
                    docs={content.directives}
                    selection={activeSelection}
                    onSelect={(sel) => {
                      setSelection(sel);
                      setSheetOpen(true);
                    }}
                  />
                  {activeSelection && (
                    <div
                      class={`explanation-slot sheet${sheetOpen ? ' open' : ''}`}
                      // Tab from the policy comes here, and screen readers read the explanation out: its name is its text.
                      tabIndex={0}
                      role="group"
                      aria-labelledby="explanation"
                    >
                      <button type="button" class="sheet-close" aria-label={t('analyzer.closeExplanation')} onClick={closeSheet}>
                        <svg viewBox="0 0 16 16" aria-hidden="true">
                          <path d="M4 4l8 8M12 4l-8 8" />
                        </svg>
                      </button>
                      <Explanation policy={policy} selection={activeSelection} issues={parsed.issues} audience={audience} content={content} />
                      {hashOffer && <HashFix key={`${currentIndex}|${hashOffer}`} policyText={policy.text} directive={hashOffer} origin={origin} audience={audience} open={hashesOpen} />}
                    </div>
                  )}
                </div>
                {/* Outside the sheet, which is hidden on phones until it opens: announced on every pick. */}
                <p class="visually-hidden" role="status">
                  {explanationSummary(t, policy, activeSelection, content)}
                </p>
                {listed.length + risks.length + former.length > 0 && (
                  <div class="issues">
                    <h2 id="things-to-check" tabIndex={-1}>
                      {t('issues.title')}
                    </h2>
                    {risks.length > 0 && <FindingList findings={risks} text={(f) => riskText(t, f, audience)} action={(f) => toolNote(t, f, analysis)} />}
                    {listed.length + former.length > 0 && (
                      // Laid out like the findings above it: a level, where, then what it means.
                      <ul class="findings issue-list">
                        {former.map((f) => (
                          <li key={`former-${f.vendor.id}-${f.feature.id}`} class="finding level-check former-address">
                            <span class="level">{t('issues.level.check')}</span>
                            <code>{f.values.join(' ')}</code>
                            <span class="desc">
                              <Rich msg="issues.former" vars={{ tool: f.vendor.name, url: f.vendor.sources[0]!, page: `/vendors/${f.vendor.id}` }} />
                            </span>
                          </li>
                        ))}
                        {listed.map((i, n) => (
                          <li key={n} class={`finding level-${issueLevel(i)}`}>
                            <span class="level">{t(`issues.level.${issueLevel(i)}`)}</span>
                            {(i.directive || i.value) && <code>{[i.directive, i.value].filter(Boolean).join(' ')}</code>}
                            <span class="desc">{issueText(t, i)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {risks.length > 0 && (
                      <button type="button" class="link-button" onClick={showSecurityReview}>
                        {t('issues.securityReview')}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {view === 'allows' && (
              <div {...tabPanelProps('view', 'allows')} class="panel">
                <div class="panel-head">
                  <PolicySwitch parsed={parsed} value={currentIndex} onChange={setPolicyIndex} />
                  <p class="muted">{t('map.intro')}</p>
                </div>
                <AllowMap policy={policy} origin={origin} audience={audience} content={content} findings={analysis.findings} policyIndex={currentIndex} />
              </div>
            )}

            {view === 'tools' && (
              <div {...tabPanelProps('view', 'tools')} class="panel">
                <p class="panel-intro">{t('vendors.intro')}</p>
                <VendorChecker
                  vendors={content.vendors}
                  selected={selectedVendors}
                  checks={analysis.vendors}
                  guessed={guessed}
                  audience={audience}
                  onChange={setSelectedVendors}
                />
                {analysis.vendors.length > 0 && parsed.policies.some((p) => !p.reportOnly && requiresTrustedTypes(p)) && <TrustedTypesNote />}
                {analysis.vendors.length > 0 && (
                  <p class="next-step">
                    <button type="button" class="button" onClick={() => goTo('report')}>
                      {t(`report.cta.${audience}`)}
                    </button>
                  </p>
                )}
              </div>
            )}

            {view === 'report' && (
              <div {...tabPanelProps('view', 'report')} class="panel">
                <ReportPanel
                  analysis={analysis}
                  audience={audience}
                  site={site}
                  vendors={content.vendors}
                  directives={content.directives}
                  exportOptions={exportOptions}
                  onExportOptions={setExportOptions}
                  onPickTools={() => {
                    pickingTools.current = true;
                    goTo('tools');
                  }}
                  onHashes={showHashes}
                />
              </div>
            )}
          </section>
        )}
      </div>
    </I18n.Provider>
  );
}
