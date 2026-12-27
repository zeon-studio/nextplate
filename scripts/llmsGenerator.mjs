import { parse } from "node-html-parser";
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import TurndownService from "turndown";
import config from "../src/config/config.json" with { type: "json" };
import { getLlmsLocale, isListed } from "./llmsRoutes.mjs";

const APP_DIR = ".next/server/app";
const ROUTES_MANIFEST = ".next/app-path-routes-manifest.json";
const STANDALONE_SERVER = ".next/standalone/server.js";
const NEXT_BIN = "node_modules/next/dist/bin/next";
const PUBLIC_DIR = "public";
// list of files written by the last run, so stale ones can be removed
const MANIFEST_PATH = ".generated/llms-manifest.json";

// ─── Routes ──────────────────────────────────────────────────────────────────

const { locale, prefix } = getLlmsLocale(config.internationalization);

// "/en/about" → "/about", undefined for other locales
function getPathname(route) {
  if (route === `/${locale}`) return "/";
  if (route.startsWith(`/${locale}/`)) return route.slice(locale.length + 1);
}

const isListedRoute = (route) => {
  const pathname = getPathname(route);
  return Boolean(pathname) && isListed(pathname, config.llms);
};

const toPublicRoute = (route) =>
  `${prefix}${getPathname(route)}`.replace(/(?<=.)\/$/, "");

const routeToMdFile = (route) =>
  route === "/" ? "index.md" : `${route.slice(1)}.md`;

const toUrl = (pathname) => {
  const { base_url, base_path = "/" } = config.site;
  return `${base_url}/${base_path}/${pathname}`
    .replace(/(?<!:)\/{2,}/g, "/")
    .replace(/\/$/, "");
};

// routes rendered to html at build time
function getStaticRoutes() {
  return fs
    .readdirSync(APP_DIR, { recursive: true })
    .map((file) => file.split(path.sep).join("/"))
    .filter((file) => file.endsWith(".html") && !file.includes("["))
    .map((file) => `/${file.replace(/\.html$/, "").replace(/^index$/, "")}`);
}

// routes rendered on request, dynamic segments can't be enumerated
function getServerRoutes(staticRoutes) {
  const manifest = JSON.parse(fs.readFileSync(ROUTES_MANIFEST, "utf8"));
  return Object.entries(manifest)
    .filter(([file]) => file.endsWith("/page"))
    .map(([, route]) => route.replace("[locale]", locale))
    .filter((route) => !route.includes("["))
    .filter((route) => !staticRoutes.includes(route));
}

// ─── HTML to markdown ────────────────────────────────────────────────────────

const turndown = new TurndownService({
  headingStyle: "atx",
  codeBlockStyle: "fenced",
  bulletListMarker: "-",
});

turndown.addRule("link", {
  filter: (node) => node.nodeName === "A" && node.getAttribute("href"),
  replacement: (content, node) => {
    const text = content.trim();
    // block content can't live inside a markdown link
    if (!text || text.includes("\n")) return content;
    return `[${text}](${node.getAttribute("href")})`;
  },
});

turndown.addRule("listItem", {
  filter: "li",
  replacement: (content, node, options) => {
    if (!content.trim()) return "";
    const parent = node.parentNode;
    let prefix = `${options.bulletListMarker} `;
    if (parent.nodeName === "OL") {
      const start = Number(parent.getAttribute("start") || 1);
      prefix = `${start + Array.from(parent.children).indexOf(node)}. `;
    }
    const text = content
      .trim()
      .replace(/\n/g, `\n${" ".repeat(prefix.length)}`)
      .replace(/\n\s+\n/g, "\n\n");
    return `${prefix}${text}${node.nextSibling ? "\n" : ""}`;
  },
});

turndown.addRule("tableCell", {
  filter: ["th", "td"],
  replacement: (content) =>
    ` ${content
      .trim()
      .replace(/\s*\n\s*/g, " ")
      .replace(/\|/g, "\\|")} |`,
});

turndown.addRule("tableRow", {
  filter: "tr",
  replacement: (content, node) => {
    let table = node.parentNode;
    while (table.nodeName !== "TABLE" && table.parentNode) {
      table = table.parentNode;
    }
    // markdown tables need a separator below the first row
    const isFirstRow = table.querySelector("tr") === node;
    const separator = `\n|${" --- |".repeat(node.children.length)}`;
    return `\n|${content}${isFirstRow ? separator : ""}`;
  },
});

turndown.addRule("tableSection", {
  filter: ["thead", "tbody", "tfoot"],
  replacement: (content) => content,
});

function htmlToPage(html) {
  const root = parse(html);
  const main = root.querySelector("main") || root.querySelector("body") || root;

  const titleElement =
    ["h1", "h2", "h3"].map((tag) => main.querySelector(tag)).find(Boolean) ||
    root.querySelector("title");
  const title = titleElement?.text.replace(/\s+/g, " ").trim() || "";
  const description =
    root
      .querySelector('meta[name="description"]')
      ?.getAttribute("content")
      ?.trim() || "";

  main
    .querySelectorAll(
      "script, style, noscript, template, iframe, svg, nav, header, footer, aside",
    )
    .forEach((element) => element.remove());

  // point optimized images to their original source
  main.querySelectorAll("img").forEach((img) => {
    const src = img.getAttribute("src");
    if (src?.startsWith("/_next/image")) {
      const original = new URL(src, "http://localhost").searchParams.get("url");
      if (original) img.setAttribute("src", original);
    }
  });

  // links wrapping a whole card: move the link into the card heading
  main.querySelectorAll("a[href]").forEach((link) => {
    const headings = link.querySelectorAll("h1, h2, h3, h4, h5, h6");
    if (!headings.length) return;
    const anchor = parse("<a></a>").querySelector("a");
    anchor.setAttribute("href", link.getAttribute("href"));
    headings.forEach((heading) => {
      anchor.innerHTML = heading.innerHTML;
      heading.innerHTML = anchor.outerHTML;
    });
    link.replaceWith(link.innerHTML);
  });

  return { title, description, content: turndown.turndown(main.innerHTML) };
}

// ─── Output ──────────────────────────────────────────────────────────────────

function buildMarkdown({ route, title, description, content }) {
  // JSON strings are valid YAML strings
  const frontmatter = [
    `title: ${JSON.stringify(title)}`,
    `url: ${JSON.stringify(toUrl(route))}`,
    ...(description ? [`description: ${JSON.stringify(description)}`] : []),
  ];
  return `---\n${frontmatter.join("\n")}\n---\n\n${content}\n`;
}

function buildLlmsTxt(pages, linkToMd = true) {
  const { meta_description } = config.metadata;
  const groups = {};
  for (const page of pages) {
    const name = page.route.slice(prefix.length).split("/")[1] || "home";
    (groups[name] ??= []).push(page);
  }

  const sections = Object.entries(groups).map(([name, items]) => {
    const links = items.map(({ route, title, description }) => {
      const url = toUrl(linkToMd ? routeToMdFile(route) : route);
      return `- [${title}](${url})${description ? `: ${description}` : ""}`;
    });
    const heading = name.charAt(0).toUpperCase() + name.slice(1);
    return `## ${heading.replace(/-/g, " ")}\n\n${links.join("\n")}`;
  });

  return (
    [
      `# ${config.site.title}`,
      ...(meta_description ? [`> ${meta_description}`] : []),
      "This file helps language models discover the most useful content on this site.",
      ...sections,
    ].join("\n\n") + "\n"
  );
}

function buildLlmsFullTxt(pages) {
  const sections = pages.map(({ route, title, description, content }) =>
    [`## ${title}`, `URL: ${toUrl(route)}`, description, content]
      .filter(Boolean)
      .join("\n\n"),
  );
  return `# ${config.site.title}\n\nURL: ${toUrl("/")}\n\n${sections.join("\n\n---\n\n")}\n`;
}

// ─── Server rendered pages ───────────────────────────────────────────────────

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

// render pages with the server that was just built. Requests are anonymous and
// redirects are not followed, so pages behind a login never end up in the output
async function renderServerRoutes(routes) {
  const slash = config.site.trailing_slash ? "/" : "";
  const port = await getFreePort();
  const { base_path = "/" } = config.site;
  const baseUrl = `http://127.0.0.1:${port}${base_path === "/" ? "" : base_path}`;
  // the standalone server only exists when built with BUILD_STANDALONE=true
  const command = fs.existsSync(STANDALONE_SERVER)
    ? [STANDALONE_SERVER]
    : [NEXT_BIN, "start"];
  const server = spawn(process.execPath, command, {
    env: { ...process.env, PORT: String(port), HOSTNAME: "127.0.0.1" },
    stdio: "ignore",
  });

  try {
    const request = (route) =>
      fetch(baseUrl + route + (route === "/" ? "" : slash), {
        headers: { Accept: "text/html" },
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      });

    // wait until the server accepts connections
    for (let attempt = 0; attempt < 50; attempt++) {
      const ready = await request("/robots.txt").then(
        () => true,
        () => false,
      );
      if (ready || server.exitCode !== null) break;
      await new Promise((resolve) => setTimeout(resolve, 400));
    }

    const pages = [];
    for (const route of routes) {
      try {
        const response = await request(route);
        if (response.status !== 200) {
          console.warn(`[llms] skipped ${route}: status ${response.status}`);
          continue;
        }
        pages.push({ route, ...htmlToPage(await response.text()) });
      } catch (error) {
        console.warn(`[llms] skipped ${route}: ${error.message}`);
      }
    }
    return pages;
  } finally {
    server.kill();
  }
}

// ─── Main ────────────────────────────────────────────────────────────────────

function removePreviousFiles() {
  if (!fs.existsSync(MANIFEST_PATH)) return;
  const publicDir = path.resolve(PUBLIC_DIR);

  for (const file of JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"))) {
    const filePath = path.resolve(publicDir, file);
    if (!filePath.startsWith(publicDir + path.sep)) continue;
    fs.rmSync(filePath, { force: true });

    // remove folders that became empty
    let dir = path.dirname(filePath);
    while (
      dir !== publicDir &&
      fs.existsSync(dir) &&
      !fs.readdirSync(dir).length
    ) {
      fs.rmdirSync(dir);
      dir = path.dirname(dir);
    }
  }
  fs.rmSync(MANIFEST_PATH);
}

async function main() {
  const { generate_llms_txt, generate_llms_full_txt, generate_individual_md } =
    config.llms;

  removePreviousFiles();
  if (!generate_llms_txt && !generate_llms_full_txt && !generate_individual_md)
    return;

  if (!fs.existsSync(APP_DIR) || !fs.existsSync(ROUTES_MANIFEST)) {
    throw new Error("Next.js build output not found, run `pnpm build` first");
  }

  const allStaticRoutes = getStaticRoutes();
  const serverRoutes = getServerRoutes(allStaticRoutes)
    .filter(isListedRoute)
    .map(toPublicRoute);

  const pages = allStaticRoutes.filter(isListedRoute).map((route) => {
    const html = fs.readFileSync(path.join(APP_DIR, `${route}.html`), "utf8");
    return { route: toPublicRoute(route), ...htmlToPage(html) };
  });
  if (serverRoutes.length) {
    pages.push(...(await renderServerRoutes(serverRoutes)));
  }
  for (const page of pages) page.title ||= page.route;
  pages.sort((a, b) => a.route.localeCompare(b.route));

  const files = {};
  if (generate_individual_md) {
    for (const page of pages) {
      files[routeToMdFile(page.route)] = buildMarkdown(page);
    }
  }
  if (generate_llms_txt) {
    files["llms.txt"] = buildLlmsTxt(pages, generate_individual_md);
  }
  if (generate_llms_full_txt) {
    files["llms-full.txt"] = buildLlmsFullTxt(pages);
  }

  for (const [file, content] of Object.entries(files)) {
    const filePath = path.join(PUBLIC_DIR, file);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content);
  }
  fs.mkdirSync(path.dirname(MANIFEST_PATH), { recursive: true });
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(Object.keys(files)));

  console.log(
    `[llms] generated ${Object.keys(files).length} files from ${pages.length} pages in ${PUBLIC_DIR}/`,
  );
}

main().catch((error) => {
  console.error("[llms]", error);
  process.exit(1);
});
