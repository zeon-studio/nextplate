import config from "@/config/config.json";

const { base_path } = config.site;

export const basePath = base_path === "/" ? "" : base_path;

// next/link adds the base path on its own. Image sources and plain <a>, <img>
// and <video> tags need it added here.
export const withBasePath = (path: string) =>
  /^\/(?!\/)/.test(path) ? `${basePath}${path}` : path;
