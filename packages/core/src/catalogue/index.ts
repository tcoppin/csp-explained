/** Working with catalogue entries. The entries themselves aren't here. */
export { groupByCategory } from './categories.ts';
export { fieldValues, readField, readHosts, resolveVendor, withFieldValue } from './fields.ts';
export { addressLines, addressOf, matchAddress, sourceMatchesAddress } from './lookup.ts';
export type { AddressLine } from './lookup.ts';
export { defaultNeeds, requirementsOf } from './requirements.ts';
export { matchesTool } from './search.ts';
export type { Feature, FeatureRequirement, Field, Vendor, VendorCategory } from './types.ts';
