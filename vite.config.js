import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import { DESCRIPTION, TITLE, site } from "./site.config.js";

function pageUrl() {
  return site.pageUrl.endsWith("/") ? site.pageUrl : `${site.pageUrl}/`;
}

function esc(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;");
}

export default defineConfig({
  base: "/home-value/",
  build: {
    rollupOptions: {
      input: {
        main: resolve("index.html"),
        card: resolve("card/index.html"),
      },
    },
  },
  server: {
    host: "0.0.0.0",
    port: 4321,
    strictPort: true,
  },
  preview: {
    host: "0.0.0.0",
    port: 4322,
    strictPort: true,
  },
  plugins: [
    {
      name: "site-meta",
      // Run before Vite's dev HTML pass. That pass treats a placeholder like
      // __PAGE_URL__ as a relative path and prefixes `base`, which would turn
      // the canonical URL into /home-value/https://...
      transformIndexHtml: {
        order: "pre",
        handler(html) {
          const shareImage = new URL("home-worth-share.jpg", pageUrl()).href;
          return html
            .replaceAll("__TITLE__", esc(TITLE))
            .replaceAll("__DESCRIPTION__", esc(DESCRIPTION))
            .replaceAll("__PAGE_URL__", esc(pageUrl()))
            .replaceAll("__SHARE_IMAGE_URL__", esc(shareImage))
            // JS-string safe: the placeholder lives in the early lookup script,
            // not in an HTML attribute. HTML-escaping & would break the URL.
            .replaceAll(
              "__LEAD_ENDPOINT__",
              JSON.stringify(site.leadEndpoint).slice(1, -1),
            );
        },
      },
    },
    {
      name: "absolute-public-assets",
      apply: "build",
      // Dev rewrites ./ to the base. The production HTML leaves ./ in place,
      // which breaks the logo on /v/{code} when 404.html is served there.
      transformIndexHtml(html) {
        return html
          .replaceAll('href="./favicon.png"', 'href="/home-value/favicon.png"')
          .replaceAll('src="./criterion-logo.png"', 'src="/home-value/criterion-logo.png"');
      },
    },
    {
      name: "buyer-hub-endpoint",
      // public/buy is static so a custom domain can use relative paths.
      // The lead URL stays in site.config.js and is injected here, not hardcoded.
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const pathOnly = (req.url || "").split("?")[0];
          if (pathOnly !== "/home-value/buy/hub.js" && pathOnly !== "/buy/hub.js") return next();
          const raw = readFileSync(resolve("public/buy/hub.js"), "utf8");
          res.setHeader("Content-Type", "text/javascript; charset=utf-8");
          res.setHeader("Cache-Control", "no-store");
          res.end(raw.replaceAll("__LEAD_ENDPOINT_JSON__", JSON.stringify(site.leadEndpoint)));
        });
      },
      closeBundle() {
        const file = resolve("dist/buy/hub.js");
        const next = readFileSync(file, "utf8").replaceAll(
          "__LEAD_ENDPOINT_JSON__",
          JSON.stringify(site.leadEndpoint),
        );
        if (next.includes("__LEAD_ENDPOINT_JSON__") || !next.includes(site.leadEndpoint)) {
          throw new Error("Buyer hub lead endpoint was not injected from site.config.js");
        }
        writeFileSync(file, next);
      },
    },
    {
      name: "spa-fallback",
      apply: "build",
      closeBundle() {
        // GitHub Pages has no rewrite rules. 404.html is the built page, so
        // /v/{code} and /thanks keep the real URL and this app can read it.
        const dist = resolve("dist");
        copyFileSync(resolve(dist, "index.html"), resolve(dist, "404.html"));
      },
    },
  ],
});
