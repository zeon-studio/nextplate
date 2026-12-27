import fs from "node:fs";
import path from "node:path";
import { slug as slugify } from "github-slugger";
import matter from "gray-matter";
const configPath = path.join(process.cwd(), "src", "config", "config.json");
const config = JSON.parse(fs.readFileSync(configPath, "utf8"));

const CONTENT_DEPTH = 2;
const JSON_FOLDER = "./.json";
const SEARCHABLE_FOLDERS = config.settings.searchable_folders;
const localeConfig = config.internationalization;

// get data from markdown
const getData = (folder, groupDepth, locale) => {
  const getPath = fs.readdirSync(folder);
  const removeIndex = getPath.filter((item) => !item.startsWith("_"));

  const pages = removeIndex.flatMap((filename) => {
    const filepath = path.join(folder, filename);
    const stats = fs.statSync(filepath);
    const isFolder = stats.isDirectory();

    if (isFolder) {
      return getData(filepath, groupDepth, locale);
    } else if (filename.endsWith(".md") || filename.endsWith(".mdx")) {
      const file = fs.readFileSync(filepath, "utf-8");
      const { data, content } = matter(file);

      // same rules as src/lib/contentParser.ts, hidden pages must not be searchable
      if (data.draft || new Date(data.date || 0) > new Date()) return [];

      const pathParts = filepath.split(path.sep);
      const slug =
        data.slug ||
        filepath
          .replace(/\.[^/.]+$/, "")
          .split(path.sep)
          .slice(CONTENT_DEPTH)
          .map((part) => slugify(part))
          .join("/");
      const group = pathParts[groupDepth];

      return {
        group: group,
        slug: slug,
        locale: locale || null,
        frontmatter: {
          title: data.title || "",
          description: data.description || "",
          categories: data.categories || [],
          tags: data.tags || [],
        },
        content: content,
      };
    } else {
      return [];
    }
  });

  return pages;
};

try {
  // create folder if it doesn't exist
  if (!fs.existsSync(JSON_FOLDER)) {
    fs.mkdirSync(JSON_FOLDER);
  }

  // create json files for each locale
  const jsonFiles = {};

  SEARCHABLE_FOLDERS.forEach((key) => {
    jsonFiles[key] = [];
  });

  localeConfig.locales.forEach((locale) => {
    SEARCHABLE_FOLDERS.forEach((folder) => {
      const folderPosts = getData(
        `src/content/${locale.value}/${folder}`,
        3,
        locale.value,
      );
      jsonFiles[folder].push(...folderPosts);
    });
  });

  // save combined posts from all locales
  Object.keys(jsonFiles).forEach((key) => {
    fs.writeFileSync(
      `${JSON_FOLDER}/${key}.json`,
      JSON.stringify(jsonFiles[key]),
    );
  });

  // merger json files for search
  const search = [];
  Object.keys(jsonFiles).forEach((key) => {
    search.push(...jsonFiles[key]);
  });

  fs.writeFileSync(`${JSON_FOLDER}/search.json`, JSON.stringify(search));
} catch (err) {
  console.error(err);
}
