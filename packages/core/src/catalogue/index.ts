/** Working with catalogue entries. The entries themselves aren't here. */
export { groupByCategory } from './categories.ts';
export { formerAddresses } from './former.ts';
export { toolsInPolicy } from './guess.ts';
export type { FormerAddress } from './former.ts';
export { fieldValues, readField, readHosts, resolveVendor, withFieldValue } from './fields.ts';
export { addressLines, addressOf, matchAddress, sourceMatchesAddress } from './lookup.ts';
export type { AddressLine } from './lookup.ts';
export { defaultNeeds, requirementsOf } from './requirements.ts';
export { matchesTool } from './search.ts';
export { closeTools, pickTools } from './selection.ts';
export type { AskedTool, ToolProblem } from './selection.ts';
export type { Feature, FeatureRequirement, Field, FormerFeature, Vendor, VendorCategory } from './types.ts';
