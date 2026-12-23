/** The reports as text. Each takes a `Translate`, for its language. */
export { deploySnippet, developerReport, headerName, headersBesideMeta, metaBesideHeaders, policyDiff, reportOnlyNote, TARGETS } from './developer.ts';
export type { Target } from './developer.ts';
export { issueText } from './issues.ts';
export { findingPlace, findingText, isSyntaxFinding, risksToCheck, suggestsStrictPolicy, riskText, securityReport, summaryLine, toolNote } from './security.ts';
export { pairParts, partsOf } from './parts.ts';
export type { Part, PartPair, Parts } from './parts.ts';
export { itRequest, itReview, withVendorText } from './simple.ts';
export type { ItRequestOptions, MessageFormat } from './simple.ts';
export { resultsCsv, resultsJson, whatText } from './violation-results.ts';
export type { ResultsMeta } from './violation-results.ts';
