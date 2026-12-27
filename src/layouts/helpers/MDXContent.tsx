import { withBasePath } from "@/lib/utils/basePath";
import shortcodes from "@/shortcodes/all";
import { MDXRemote } from "next-mdx-remote/rsc";
import { ComponentProps } from "react";
import remarkGfm from "remark-gfm";

const components = {
  ...shortcodes,
  // markdown links
  a: ({ href, ...rest }: ComponentProps<"a">) => (
    <a href={href && withBasePath(href)} {...rest} />
  ),
  // markdown images
  img: ({ src, alt = "", ...rest }: ComponentProps<"img">) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={typeof src === "string" ? withBasePath(src) : src}
      alt={alt}
      {...rest}
    />
  ),
};

const MDXContent = ({ content }: { content: any }) => {
  interface IMdxOptions {
    remarkPlugins?: any[];
    rehypePlugins?: any[];
  }
  const mdxOptions: IMdxOptions = {
    remarkPlugins: [remarkGfm],
  };

  return (
    <>
      {/* @ts-ignore */}
      <MDXRemote
        source={content}
        components={components}
        options={{ mdxOptions }}
      />
    </>
  );
};

export default MDXContent;
