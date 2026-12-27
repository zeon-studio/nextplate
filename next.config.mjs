import createNextIntlPlugin from "next-intl/plugin";
import {
  getLlmsLocale,
  isListed,
  listedPathRegex,
} from "./scripts/llmsRoutes.mjs";
import config from "./src/config/config.json" with { type: "json" };

// Serve the generated .md version of a page to clients (e.g. AI agents) that
// send `Accept: text/markdown`
const acceptsMarkdown = [
  { type: "header", key: "accept", value: ".*text/markdown.*" },
];
const { locale, prefix } = getLlmsLocale(config.internationalization);
const otherLocales = config.internationalization.locales
  .map(({ value }) => value)
  .filter((value) => value !== locale);
const notOtherLocale = otherLocales.length
  ? `(?!(?:${otherLocales.join("|")})(?:/|$))`
  : "";
const slash = config.site.trailing_slash ? "/" : "";
const listedPath = `${listedPathRegex(config.llms)}[^.]+`;

// `source` is the public url. src/proxy.ts adds the default locale to it before
// rewrites apply, so those have to match `rewriteSource`
const markdownPages = config.llms.generate_individual_md
  ? [
      ...(isListed("/", config.llms)
        ? [
            {
              source: `${prefix}${slash}` || "/",
              rewriteSource: `/${locale}{/}?`,
              file: `${prefix || "/index"}.md`,
            },
          ]
        : []),
      {
        source: `${prefix}/:path(${notOtherLocale}${listedPath})${slash}`,
        rewriteSource: `/${locale}/:path(${listedPath})${slash}`,
        file: `${prefix}/:path.md`,
      },
    ]
  : [];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  basePath: config.site.base_path !== "/" ? config.site.base_path : "",
  trailingSlash: config.site.trailing_slash,
  output: process.env.BUILD_STANDALONE === "true" ? "standalone" : undefined,
  async rewrites() {
    return {
      beforeFiles: markdownPages.map(({ rewriteSource, file }) => ({
        source: rewriteSource,
        has: acceptsMarkdown,
        destination: file,
      })),
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    // keep shared caches from serving markdown to browsers
    return markdownPages.map(({ source }) => ({
      source,
      has: acceptsMarkdown,
      headers: [{ key: "Vary", value: "Accept" }],
    }));
  },
};

export default createNextIntlPlugin("./src/i18n/request.ts")(nextConfig);
