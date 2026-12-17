import { outdatedIssueUrl } from '../../config';
import type { Translate } from '../../i18n';
import type { VendorCheck } from '@csp-explained/core';
import type { Vendor } from '@csp-explained/core/catalogue';
import { decidingCheck, decidingDirective, reportingDirective, shownVerdict, type RequirementResult, type Audience } from '@csp-explained/core/csp';
import { track } from '../../scripts/track';
import { NewTabLink } from '../ui/NewTabLink';
import { ToolPicker } from '../policy/ToolPicker';
import { ToolFields } from '../policy/ToolFields';
import { ToolWarning } from '../policy/ToolWarning';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { useT } from '../ui/i18n';

interface Props {
  vendors: Vendor[];
  /** vendor id → selected feature ids */
  selected: Record<string, string[]>;
  checks: VendorCheck[];
  /** The tools the policy seems set up for, offered while none is picked. */
  guessed: Vendor[];
  audience: Audience;
  onChange: (selected: Record<string, string[]>) => void;
}

function requirementText(t: Translate, r: RequirementResult): string {
  const directive = decidingDirective(r) ?? '';
  if (r.verdict === 'allowed') {
    const source = decidingCheck(r)?.match.matchedBy?.raw;
    const allowed = source ? t('vendors.requirement.allowed', { directive, source }) : t('vendors.requirement.allowedUnrestricted');
    return r.reported ? `${allowed}. ${t('vendors.requirement.alsoReported', { directive: reportingDirective(r) ?? '' })}` : allowed;
  }
  return t(`vendors.requirement.${r.verdict}`, { directive });
}

export function VendorChecker({ vendors, selected, checks, guessed, audience, onChange }: Props) {
  const t = useT();
  const toggleVendor = (id: string) => {
    const next = { ...selected };
    const vendor = vendors.find((v) => v.id === id);
    if (next[id]) delete next[id];
    else if (vendor) {
      next[id] = vendor.features.filter((f) => f.default).map((f) => f.id);
      track('tool', { tool: id });
    }
    onChange(next);
  };

  // Adding the guessed tools takes away the button that did it: the focus goes to the first result, only if it was lost.
  const addingGuessed = useRef(false);
  const addGuessed = () => {
    const next = { ...selected };
    for (const vendor of guessed) {
      next[vendor.id] = vendor.features.filter((f) => f.default).map((f) => f.id);
      track('tool', { tool: vendor.id });
    }
    addingGuessed.current = true;
    onChange(next);
  };
  useLayoutEffect(() => {
    if (!addingGuessed.current || checks.length === 0) return;
    addingGuessed.current = false;
    if (document.activeElement && document.activeElement !== document.body) return;
    document.querySelector<HTMLElement>('.vendor-result h3')?.focus();
  }, [checks.length]);

  const toggleFeature = (vendorId: string, featureId: string) => {
    const current = selected[vendorId] ?? [];
    const features = current.includes(featureId) ? current.filter((f) => f !== featureId) : [...current, featureId];
    onChange({ ...selected, [vendorId]: features });
  };

  return (
    <div class="vendors">
      <ToolPicker vendors={vendors} selected={Object.keys(selected)} onToggle={toggleVendor} />

      {checks.length === 0 && guessed.length > 0 && (
        <div class="tool-guess">
          <p>{t('vendors.guess', { tools: new Intl.ListFormat(t.locale, { type: 'conjunction' }).format(guessed.map((v) => v.name)) })}</p>
          <button type="button" class="button quiet" onClick={addGuessed}>
            {t('vendors.guessCheck', { count: guessed.length })}
          </button>
        </div>
      )}

      {checks.map(({ vendor, results, verdict, reported }) => (
        <section key={vendor.id} class={`vendor-result verdict-border-${shownVerdict({ verdict, reported })}`} aria-labelledby={`v-${vendor.id}`}>
          <header>
            <h3 id={`v-${vendor.id}`} tabIndex={-1}>
              {vendor.name}
            </h3>
            <p class={`verdict verdict-${shownVerdict({ verdict, reported })}`}>
              {t(verdict === 'allowed' && reported ? 'vendors.verdict.allowedReported' : `vendors.verdict.${verdict}`)}
            </p>
          </header>
          <ToolWarning text={vendor.warning} />

          {vendor.features.length > 1 && (
            <fieldset class="features">
              <legend>{t('vendors.features')}</legend>
              {vendor.features.map((f) => (
                <label key={f.id}>
                  <input type="checkbox" checked={selected[vendor.id]?.includes(f.id)} onChange={() => toggleFeature(vendor.id, f.id)} />{' '}
                  {f.label}
                </label>
              ))}
            </fieldset>
          )}
          <ToolFields vendor={vendor} selected={selected[vendor.id] ?? []} onChange={(next) => onChange({ ...selected, [vendor.id]: next })} />

          {(() => {
            // What needs doing first; what already works stays one click away.
            const toFix = results.filter((r) => shownVerdict(r) !== 'allowed');
            const working = results.filter((r) => shownVerdict(r) === 'allowed');
            const list = (rs: RequirementResult[]) => (
              <ul class="requirements">
                {rs.map((r, i) => (
                  <li key={i} class={`req req-${shownVerdict(r)}`}>
                    <span class="req-what">
                      {t(`resources.${r.requirement.type}`)} <code>{r.requirement.source}</code>
                    </span>
                    <span class="req-why">
                      {audience === 'simple'
                        ? r.verdict === 'allowed' && r.reported
                          ? `${r.requirement.reason} ${t('vendors.requirement.alsoReportedSimple')}`
                          : r.requirement.reason
                        : requirementText(t, r)}
                    </span>
                  </li>
                ))}
              </ul>
            );
            return (
              <>
                {toFix.length > 0 && list(toFix)}
                {working.length > 0 && (
                  <details class="working">
                    <summary>{t('vendors.working', { count: working.length })}</summary>
                    {list(working)}
                  </details>
                )}
              </>
            );
          })()}

          {verdict === 'needs-nonce' && vendor.nonce?.how && (
            <p class="nonce-how">
              <strong>{t('vendors.nonceHow')}:</strong> {vendor.nonce.how}
            </p>
          )}
          {vendor.notes && <p class="muted">{vendor.notes}</p>}

          <p class="provenance muted">
            {vendor.confidence === 'verified' ? t('vendors.verified', { date: vendor.lastVerified }) : t('vendors.partial')}.{' '}
            {vendor.sources.map((s, i) => (
              <NewTabLink key={s} href={s} label={t('vendors.sources') + (vendor.sources.length > 1 ? ` ${i + 1}` : '')} />
            ))}
            <span class="provenance-report">
              <NewTabLink href={outdatedIssueUrl(vendor.id, vendor.name)} label={t('vendors.reportOutdated')} />
            </span>
          </p>
        </section>
      ))}
    </div>
  );
}
