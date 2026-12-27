import { isListed, listedPathRegex } from "./scripts/llmsRoutes.mjs";
import config from "./src/config/config.json" with { type: "json" };

// Serve the generated .md version of a page to clients (e.g. AI agents) that
// send `Accept: text/markdown`
const acceptsMarkdown = [
  { type: "header", key: "accept", value: ".*text/markdown.*" },
];
const slash = config.site.trailing_slash ? "/" : "";
const markdownPages = config.llms.generate_individual_md
  ? [
      ...(isListed("/", config.llms)
        ? [{ source: "/", file: "/index.md" }]
        : []),
      {
        source: `/:path(${listedPathRegex(config.llms)}[^.]+)${slash}`,
        file: "/:path.md",
      },
    ]
  : [];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  basePath: config.site.base_path !== "/" ? config.site.base_path : "",
  trailingSlash: config.site.trailing_slash,
  output: "standalone",
  async rewrites() {
    return {
      beforeFiles: markdownPages.map(({ source, file }) => ({
        source,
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

export default nextConfig;
