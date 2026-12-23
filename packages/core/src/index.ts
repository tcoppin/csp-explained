/** The main functions. What each entry exports is the package's public API: names are listed one by one. */
export { analyze, DEFAULT_ORIGIN, patchedPolicies, selectionsOf } from './analysis.ts';
export type { Analysis, PatchedPolicy, VendorCheck, VendorSelection } from './analysis.ts';
export {
  askedFor,
  baselinePolicy,
  buildPolicy,
  customContribution,
  groupPlaced,
  HASH_NEED,
  isHashable,
  isValidSource,
  NONCE_PLACEHOLDER,
  OWN_TOOL_TYPES,
  ownToolSelection,
  placedOutcome,
  readOwnTools,
  SITE_NEEDS,
  siteContribution,
  siteHashesOf,
  vendorContribution,
  withHashes,
} from './build.ts';
export type {
  BaselineMode,
  BuiltPolicy,
  Contribution,
  Contributor,
  CustomTool,
  HashableNeed,
  HashedPolicy,
  OwnTool,
  OwnToolProblem,
  PlacedGroup,
  PlacedOutcome,
  PlacedRequirement,
  SiteHashes,
  SiteNeed,
} from './build.ts';
export { compare } from './comparison.ts';
export type { Comparison, RequirementChange, Trend, VendorChange } from './comparison.ts';
export type { ParseResult, Policy } from './csp/model.ts';
export { parse } from './csp/parser.ts';
export { evaluateSecurity } from './csp/security.ts';
export { behaviourFindings, changeRisks, comparisonOverview, overviewSentences, riskOf } from './risk.ts';
export type { ChangeRisk, ComparisonOverview, FindingRisk } from './risk.ts';
export type { SecurityFinding } from './csp/security.ts';
export { explainReports, NOISE_KINDS, readDay, readDomain } from './violation-reports.ts';
export type { ExplainedReports, NoiseKind, Readiness, ReportGroup, ReportOptions, ReportPolicy, Risk, RiskReason } from './violation-reports.ts';
export { explainViolations } from './violations.ts';
export type { ExplainedMessages, ExplainedViolation, ExplainOptions, PolicyLine, ToolUse, WeakerFix } from './violations.ts';
