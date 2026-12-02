import type { Locale } from '@csp-explained/core/i18n';
import { loadContent, readContentFiles } from '@csp-explained/core/loader';
import type { Content, ContentSource } from '../src/content.ts';

/** The YAML content, as the core's build writes it into the package: for tests and `yarn cli`. */
const cache = new Map<Locale, Content>();
let files: ReturnType<typeof readContentFiles> | undefined;

export const yamlContent: ContentSource = async (locale) => {
  let content = cache.get(locale);
  if (!content) {
    files ??= readContentFiles();
    content = loadContent(files, locale).bundle;
    cache.set(locale, content);
  }
  return content;
};
