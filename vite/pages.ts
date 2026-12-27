import type { Plugin } from "vite";
import { pageInfo, PAGES, type PageInfo } from "../src/app/pages.ts";

const LOST: PageInfo = {
  path: "/404",
  title: "Page not found | Krikbuzz Live",
  about: "There is nothing at this address.",
  hidden: true,
};

/** Vercel says which address the finished site will have. Anywhere else, SITE_URL can. */
const site =
  process.env.SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "http://localhost:4173");

const HEAD = /<!-- page -->[\s\S]*<!-- \/page -->/;
const safe = (text: string) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** The part of index.html that is different on every page. */
function head({ path, title, about, hidden }: PageInfo) {
  const [name, words, url] = [safe(title), safe(about), `${site}${path}`];
  return [
    `<title>${name}</title>`,
    `<meta name="description" content="${words}" />`,
    hidden ? `<meta name="robots" content="noindex" />` : `<link rel="canonical" href="${url}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="Krikbuzz Live" />`,
    `<meta property="og:title" content="${name}" />`,
    `<meta property="og:description" content="${words}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${site}/og.png" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ].join("\n    ");
}

const fill = (html: string, page: PageInfo) => html.replace(HEAD, () => head(page));

const text = (...lines: string[]) => `${lines.join("\n")}\n`;

const sitemap = () => {
  const paths = ["/match/demo", ...PAGES.filter((p) => !p.hidden).map((p) => p.path)];
  return text(
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
    ...paths.map((path) => `  <url><loc>${site}${path}</loc></url>`),
    `</urlset>`,
  );
};

const robots = () =>
  text("User-agent: *", "Disallow: /api/", "Disallow: /studio", "Disallow: /me", "", `Sitemap: ${site}/sitemap.xml`);

/** Where to report a weakness (RFC 9116). It has to be renewed, so every build gives it another 300 days. */
const security = () =>
  text(
    `Contact: ${site}/security#report`,
    `Policy: ${site}/security#report`,
    "Preferred-Languages: en",
    `Canonical: ${site}/.well-known/security.txt`,
    `Expires: ${new Date(Date.now() + 300 * 86_400_000).toISOString()}`,
  );

/**
 * The app is one page that draws them all. This gives every address its own HTML file with its own title
 * and description, for search engines and link previews, which don't wait for scripts.
 */
export function pages(): Plugin {
  return {
    name: "krikbuzz-pages",
    enforce: "post",
    transformIndexHtml: {
      order: "pre",
      handler: (html, ctx) =>
        ctx.server ? fill(html, pageInfo(ctx.originalUrl?.split(/[?#]/)[0] ?? "/") ?? PAGES[0]!) : undefined,
    },
    generateBundle(_, bundle) {
      const index = bundle["index.html"];
      if (index?.type !== "asset") throw new Error("index.html is missing from the build");
      const shell = String(index.source);
      const add = (fileName: string, source: string) => this.emitFile({ type: "asset", fileName, source });
      index.source = fill(shell, PAGES[0]!);
      for (const page of PAGES.slice(1)) add(`${page.path.slice(1)}/index.html`, fill(shell, page));
      add("404.html", fill(shell, LOST));
      add("sitemap.xml", sitemap());
      add("robots.txt", robots());
      add(".well-known/security.txt", security());
    },
  };
}
