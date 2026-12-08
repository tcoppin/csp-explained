import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { readField, resolveVendor, requirementsOf } from '@csp-explained/core/catalogue';
import { readContentFiles, translationReports, parseVendor } from '@csp-explained/core/loader';
import { probeFor, classify, withoutQuery } from '@csp-explained/core/csp';

const DIR = join(import.meta.dirname, '..', 'catalogue', 'vendors');
const NO_URL_TYPES = new Set(['inline-script', 'inline-handler', 'eval', 'inline-style', 'style-attr']);

/** Returns a list of human-readable problems; empty when the catalogue is valid. */
export function validateCatalogue(dir = DIR): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();

  for (const file of readdirSync(dir).filter((f) => f.endsWith('.yaml')).sort()) {
    const where = `catalogue/vendors/${file}`;
    let vendor;
    try {
      vendor = parseVendor(readFileSync(join(dir, file), 'utf8'));
    } catch (e) {
      problems.push(`${where}: ${e instanceof Error ? e.message : String(e)}`);
      continue;
    }
    if (vendor.id !== basename(file, '.yaml')) problems.push(`${where}: id "${vendor.id}" must match the file name`);
    if (ids.has(vendor.id)) problems.push(`${where}: duplicate id "${vendor.id}"`);
    ids.add(vendor.id);
    if (!vendor.features.some((f) => f.default)) problems.push(`${where}: at least one feature must be default: true`);
    for (const source of Object.keys(vendor.watch ?? {})) {
      if (!vendor.sources.includes(source)) problems.push(`${where} › watch › ${source}: not one of the sources`);
    }
    for (const former of vendor.former ?? []) {
      if (vendor.features.some((f) => f.id === former.id)) problems.push(`${where} › former › ${former.id}: a feature already has this id`);
      // What the tool no longer documents can't be the visitor's own address: a field fills in current lines only.
      for (const source of former.requirements.flatMap((r) => r.sources)) {
        if (source.includes('{')) problems.push(`${where} › former › ${former.id} › ${source}: former addresses name no field`);
      }
    }

    // Placeholders: a declared field, where its kind can stand (an account name first in the host, a whole host
    // right after the scheme), each field used somewhere.
    const fields = new Map((vendor.fields ?? []).map((f) => [f.id, f]));
    const used = new Set<string>();
    for (const feature of vendor.features) {
      for (const source of feature.requirements.flatMap((r) => r.sources)) {
        for (const [, id] of source.matchAll(/\{([^}]*)\}/g)) {
          const field = fields.get(id!);
          used.add(id!);
          if (!field) problems.push(`${where} › ${feature.id} › ${source}: {${id}} is not one of the tool's fields`);
          else if (field.kind === 'subdomain' && !new RegExp(`^[a-z]+://[a-z0-9-]*\\{${id}\\}\\.[a-z0-9.-]+[a-z]`).test(source)) {
            problems.push(`${where} › ${feature.id} › ${source}: an account name goes first in the host (https://{${id}}.vendor.com, or https://a{${id}}.vendor.com)`);
          } else if (field.kind !== 'subdomain' && !new RegExp(`^(?:[a-z]+://)?((?:[a-z0-9-]+|\\*)\\.)?\\{${id}\\}(/|$)`).test(source)) {
            problems.push(`${where} › ${feature.id} › ${source}: a whole address goes first, or after one name (https://{${id}}, www.{${id}})`);
          }
        }
      }
    }
    for (const id of fields.keys()) if (!used.has(id)) problems.push(`${where}: field "${id}" is used by no line`);
    for (const field of fields.values()) {
      if (field.values && field.kind !== 'hosts') problems.push(`${where}: field "${field.id}": values are for kind: hosts`);
      if (field.values && !field.values.includes(field.example)) problems.push(`${where}: field "${field.id}": the example must be one of the values`);
      if (new Set(field.values).size !== (field.values?.length ?? 0)) problems.push(`${where}: field "${field.id}": a value is listed twice`);
      for (const v of field.values ?? []) {
        if (!/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(v)) problems.push(`${where}: field "${field.id}": value "${v}" is not a host name`);
      }
      if (field.options && field.kind !== 'host') problems.push(`${where}: field "${field.id}": options are whole addresses (kind: host)`);
      for (const o of field.options ?? []) {
        if (readField(vendor, field, o.value) !== o.value) problems.push(`${where}: field "${field.id}": option "${o.label}" is not a host name`);
      }
    }

    // The lines as the tool's page shows them, with each field's example filled in.
    for (const feature of [...resolveVendor(vendor, {}, 'example').features, ...(vendor.former ?? [])]) {
      // Translations key a requirement's reason by its type, so each type appears once per feature.
      const types = feature.requirements.map((r) => r.type);
      for (const type of new Set(types.filter((t, i) => types.indexOf(t) !== i))) {
        problems.push(`${where} › ${feature.id}: "${type}" is listed twice; merge its sources into one requirement`);
      }
      for (const req of requirementsOf(feature)) {
        const label = `${where} › ${feature.id} › ${req.type} ${req.source}`;
        const expr = classify(req.source, { start: 0, end: req.source.length });
        const { kind } = expr;
        if (kind === 'invalid' || kind === 'token') problems.push(`${label}: not a valid CSP source expression`);
        if (withoutQuery(expr) !== expr.value) problems.push(`${label}: browsers ignore what follows "?" or "#"; leave it out`);
        if (NO_URL_TYPES.has(req.type)) {
          if (kind !== 'keyword' && kind !== 'nonce' && kind !== 'hash') {
            problems.push(`${label}: inline/eval requirements take a keyword such as 'unsafe-inline'`);
          }
        } else if (!probeFor(req, 'https://site.example')) {
          problems.push(`${label}: cannot derive a URL to test; add a probe`);
        }
      }
    }
  }
  return problems;
}

/** Translation files whose keys match nothing in English. Missing or outdated text is not a problem: see `yarn i18n:status`. */
export function validateTranslations(root?: string): string[] {
  return Object.values(translationReports(readContentFiles(root))).flatMap((r) => r.errors);
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const problems = [...validateCatalogue(), ...validateTranslations()];
  if (problems.length > 0) {
    console.error(problems.map((p) => `✗ ${p}`).join('\n'));
    process.exit(1);
  }
  console.log(`✓ catalogue is valid (${readdirSync(DIR).filter((f) => f.endsWith('.yaml')).length} vendors)`);
}
