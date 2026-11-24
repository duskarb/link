import { defineConfig } from "vite";

// /manifesto is a static page (public/manifesto.html); vercel.json rewrites it in production.
const pages = {
  name: "static-pages",
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      if (/^\/manifesto\/?(\?|#|$)/.test(req.url)) req.url = req.url.replace(/^\/manifesto\/?/, "/manifesto.html");
      next();
    });
  },
};
pages.configurePreviewServer = pages.configureServer;

export default defineConfig({ server: { host: "127.0.0.1" }, plugins: [pages] });
