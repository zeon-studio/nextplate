import fs from "fs";
import path from "path";

const SOURCE_DIRS = ["src/app", "src/hooks", "src/layouts", "src/styles"];
const SOURCE_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".css"];
const CONFIG_FILE = "src/config/config.json";
const THEME_FILE = "src/config/theme.json";
// rewritten from theme.json by every dev and build run
const GENERATED_FILE = "src/styles/generated-theme.css";
const THEME_SWITCHER_FILE = "src/layouts/components/ThemeSwitcher.tsx";

// a Tailwind class that uses the dark variant, alone or after other variants
const DARK_CLASS = "(?:[^\\s\"'`;]+:)?dark:[^\\s\"'`;]+";

// applied to every source file
const COMMON_EDITS = [
  [new RegExp(`(?<=["'\`])(?:${DARK_CLASS}[ \\t]*)+`, "g"), ""],
  [new RegExp(`[ \\t]+${DARK_CLASS}`, "g"), ""],
  [/^import ThemeSwitcher from .*\n/gm, ""],
  [/\{[^{}]*&&\s*\(?\s*<ThemeSwitcher\b[^<>]*\/>\s*\)?\s*\}/g, ""],
  [/^[ \t]*<ThemeSwitcher\b[^<>]*\/>\n/gm, ""],
  [/^\s*(?:theme_switcher: boolean|default_theme: string);\n/gm, ""],
];

const CSS_EDITS = [
  // code blocks keep their dark background, so their text stays white
  [/(?<=prose-code:)text-darkmode-text-dark\b/g, "text-white"],
  [/^[ \t]*@apply\s*;\n/gm, ""],
  [/^@custom-variant dark\b.*\n/gm, ""],
  [/(?:\/\*[^*]*dark[^*]*\*\/\s*)?^\.dark\b[^{}]*\{[^{}]*\}\n?/gim, ""],
];

const CONFIG_EDITS = [
  [/^[ \t]*"(?:logo_darkmode|theme_switcher|default_theme)":.*\n/gm, ""],
  [/,(\s*\})/g, "$1"],
];

const LAYOUT_EDITS = [
  // keep a single theme-color that no longer depends on the system theme
  [/\s*<meta\s[^>]*prefers-color-scheme: dark[^>]*\/>/g, ""],
  [/\s*media="\(prefers-color-scheme: light\)"/g, ""],
];

const FILE_EDITS = {
  "src/app/layout.tsx": LAYOUT_EDITS,
  "src/app/[locale]/layout.tsx": LAYOUT_EDITS,
  "src/layouts/components/Disqus.tsx": [
    [/^import \{ useTheme \} from "next-themes";\n/m, ""],
    [/^\s*const \{ theme \} = useTheme\(\);\n/m, ""],
    [/ key=\{theme\}/, ""],
  ],
  "src/layouts/partials/Providers.tsx": [
    [/^import \{ ThemeProvider \} from "next-themes";\n/m, ""],
    [/^import config from .*\n/m, ""],
    [/^\s*const \{ default_theme \} = config\.settings;\n/m, ""],
    [/<ThemeProvider\b[^>]*>([\s\S]*?)<\/ThemeProvider>/, "<>$1</>"],
  ],
  "src/layouts/components/Logo.tsx": [
    [/^import \{ useTheme \} from "next-themes";\n/m, ""],
    [/^import useMounted from .*\n/m, ""],
    [/^\s*const \{ theme, resolvedTheme \} = useTheme\(\);\n/m, ""],
    [/^\s*const mounted = useMounted\(\);\n/m, ""],
    [/^\s*const resolved =[\s\S]*?: logo;\n/m, ""],
    [/resolvedLogo: resolved\b/, "resolvedLogo: logo"],
    [/^\s*(?:logo_darkmode|mounted|theme|resolvedTheme),\n/gm, ""],
    [/^\s*logo_darkmode: string;\n/m, ""],
  ],
};

// anything left after the edits means a file was customized
const LEFTOVERS =
  /next-themes|useTheme\b|ThemeProvider|ThemeSwitcher|resolvedTheme|logo_darkmode|theme_switcher|default_theme|-darkmode-|(?<=["'`\s])dark:[\w[]|^\.dark\b/m;

function getSourceFiles(directory) {
  return fs
    .readdirSync(directory, { recursive: true })
    .map((file) => path.join(directory, file).split(path.sep).join("/"))
    .filter(
      (file) =>
        SOURCE_EXTENSIONS.includes(path.extname(file)) &&
        file !== GENERATED_FILE,
    );
}

function applyEdits(content, edits) {
  return edits.reduce(
    (result, [pattern, replacement]) => result.replace(pattern, replacement),
    content,
  );
}

function main() {
  const updates = new Map();
  const deletions = [];
  const unresolved = [];

  for (const file of SOURCE_DIRS.flatMap(getSourceFiles)) {
    if (file === THEME_SWITCHER_FILE) {
      deletions.push(file);
      continue;
    }
    const content = fs.readFileSync(file, "utf8");
    const updated = applyEdits(content, [
      ...COMMON_EDITS,
      ...(file.endsWith(".css") ? CSS_EDITS : []),
      ...(FILE_EDITS[file] ?? []),
    ]);
    if (LEFTOVERS.test(updated)) unresolved.push(file);
    if (updated !== content) updates.set(file, updated);
  }

  const configContent = fs.readFileSync(CONFIG_FILE, "utf8");
  const config = JSON.parse(configContent);
  const darkLogo = config.site.logo_darkmode;
  if (darkLogo && darkLogo !== config.site.logo) {
    const logoFile = path.join("public", darkLogo);
    if (fs.existsSync(logoFile)) deletions.push(logoFile);
  }
  const updatedConfig = applyEdits(configContent, CONFIG_EDITS);
  JSON.parse(updatedConfig); // stop here if the edits broke the file
  if (updatedConfig !== configContent) updates.set(CONFIG_FILE, updatedConfig);

  const theme = JSON.parse(fs.readFileSync(THEME_FILE, "utf8"));
  if (theme.colors?.darkmode) {
    delete theme.colors.darkmode;
    updates.set(THEME_FILE, `${JSON.stringify(theme, null, 2)}\n`);
  }

  // all or nothing: never leave the project half converted
  if (unresolved.length) {
    console.error(
      `[darkmode] nothing was changed. Remove the dark mode code from these files by hand, then run this again:\n${unresolved.map((file) => `  - ${file}`).join("\n")}`,
    );
    process.exit(1);
  }

  if (!updates.size && !deletions.length) {
    console.log("[darkmode] no dark mode code found");
    return;
  }

  for (const [file, content] of updates) fs.writeFileSync(file, content);
  for (const file of deletions) fs.unlinkSync(file);

  for (const file of updates.keys()) console.log(`[darkmode] updated ${file}`);
  for (const file of deletions) console.log(`[darkmode] deleted ${file}`);
  console.log(
    "[darkmode] done. If nothing else uses next-themes, run `pnpm remove next-themes`",
  );
}

main();
