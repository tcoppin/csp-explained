import type { Translate } from '../i18n/translator.ts';
import type { Vendor, VendorCategory } from './types.ts';

/** Display order of vendor categories. Labels: `categories.*` in the messages. */
export const CATEGORIES: VendorCategory[] = [
  'tag-management',
  'analytics',
  'advertising',
  'experimentation',
  'session-replay',
  'consent',
  'chat',
  'payments',
  'forms',
  'monitoring',
  'library',
  'fonts',
  'cdn',
  'other',
];

/** Vendors grouped by category, in display order, empty groups left out. */
export function groupByCategory(vendors: Vendor[], t: Translate): { id: VendorCategory; label: string; vendors: Vendor[] }[] {
  return CATEGORIES.map((id) => ({ id, label: t(`categories.${id}`), vendors: vendors.filter((v) => v.category === id) }))
    .filter((g) => g.vendors.length > 0);
}
