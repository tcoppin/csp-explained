import type { Vendor } from '@csp-explained/core/catalogue';
import type { Locale } from '@csp-explained/core/i18n';

/** What the server needs from the core's data, in one language. */
export interface Content {
  vendors: Vendor[];
}

export type ContentSource = (locale: Locale) => Promise<Content>;

/**
 * The data published with the core (`@csp-explained/core/data/catalogue/<locale>`). The address is written at run
 * time: in this repository the data is only built for the package, so tests and `yarn mcp` read the YAML instead
 * (`scripts/content.ts`).
 */
export const packagedContent: ContentSource = async (locale) => {
  const catalogue = `@csp-explained/core/data/catalogue/${locale}`;
  return (await import(catalogue)) as Content;
};
