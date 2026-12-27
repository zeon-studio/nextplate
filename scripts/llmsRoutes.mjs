// Decides which pages get listed in llms.txt and have a .md version. Shared by
// llmsGenerator.mjs and the markdown rewrites in next.config.mjs, so both agree.

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Patterns are matched against the path without its leading slash:
//   /blog              → only /blog
//   /blog/ or /blog/** → /blog and everything below it
//   /blog/*            → one segment below /blog
//   /                  → every page
function patternToRegex(pattern) {
  const path = pattern.trim().replace(/^\//, "");
  if (path === "" || path === "**") return ".*";
  if (path === "*") return "[^/]+";
  if (path.endsWith("/*")) return `${escapeRegex(path.slice(0, -2))}/[^/]+`;

  const base = path.replace(/\/(\*\*)?$/, "");
  return base === path ? escapeRegex(path) : `${escapeRegex(base)}(?:/.*)?`;
}

// regex source that matches at the start of every listed path, `include`
// overrides `exclude`
export function listedPathRegex({ include = [], exclude = [] }) {
  const toGroup = (patterns) => `(?:${patterns.map(patternToRegex).join("|")})`;
  const internal = "(?!(?:api|_[^/]*)(?:/|$))";

  if (!exclude.length) return internal;
  const notExcluded = `(?!${toGroup(exclude)}/?$)`;
  if (!include.length) return internal + notExcluded;
  return `${internal}(?:(?=${toGroup(include)}/?$)|${notExcluded})`;
}

export function isListed(route, llms) {
  return new RegExp(`^${listedPathRegex(llms)}`).test(route.slice(1));
}

// AI agents understand every language, so only one is generated: English, or
// the default locale when there is no English. The default locale has no prefix
// in the url.
export function getLlmsLocale({ defaultLocale, locales }) {
  const hasEnglish = locales.some(({ value }) => value === "en");
  const locale = hasEnglish ? "en" : defaultLocale;
  return { locale, prefix: locale === defaultLocale ? "" : `/${locale}` };
}
