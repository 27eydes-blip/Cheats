// Serves the built site (dist/) from Workers KV and runs the contact form.
// Used when deploying as a Worker (npm run deploy:worker) instead of Cloudflare Pages.
// The response headers come from dist/_headers, the same file Pages would use.
import { onRequest as contact } from "../functions/api/contact.js";
import headersFile from "../dist/_headers";

const TYPES = {
  html: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8",
  json: "application/json", webmanifest: "application/manifest+json", xml: "application/xml; charset=utf-8",
  txt: "text/plain; charset=utf-8", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", ico: "image/x-icon",
  webp: "image/webp", avif: "image/avif", woff2: "font/woff2", mp4: "video/mp4",
};

// Parse Pages-style _headers: an unindented path pattern, then indented "Name: value" lines.
const RULES = [];
for (const line of headersFile.split("\n")) {
  if (!line.trim() || line.trim().startsWith("#")) continue;
  if (!/^\s/.test(line)) {
    const re = new RegExp(`^${line.trim().replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
    RULES.push({ re, set: [] });
  } else if (RULES.length) {
    const i = line.indexOf(":");
    RULES.at(-1).set.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
  }
}
const applyHeaders = (path, h) => {
  for (const r of RULES) if (r.re.test(path)) for (const [k, v] of r.set) h.set(k, v);
  return h;
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/contact") {
      const res = await contact({ request, env });
      const h = applyHeaders(url.pathname, new Headers(res.headers));
      return new Response(res.body, { status: res.status, headers: h });
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
    }
    let path = decodeURIComponent(url.pathname);
    if (path === "/index.html") return Response.redirect(`${url.origin}/`, 301);
    if (path.endsWith("/")) path += "index.html";
    if (path.includes("..") || path.startsWith("/_headers")) path = "/404.html";

    // Each deploy stores its files under its own prefix (env.BUILD), so edge caching never serves an old page.
    const key = (p) => `/${env.BUILD}${p}`;
    let status = 200;
    let body = await env.SITE.get(key(path), { type: "arrayBuffer", cacheTtl: 3600 });
    if (body === null) {
      status = 404;
      path = "/404.html";
      body = await env.SITE.get(key(path), { type: "arrayBuffer", cacheTtl: 3600 });
    }
    const ext = path.split(".").pop();
    const h = new Headers({ "Content-Type": TYPES[ext] || "application/octet-stream" });
    if (ext === "html") h.set("Cache-Control", "public, max-age=0, must-revalidate");
    applyHeaders(path, h);
    h.set("Accept-Ranges", "bytes");
    // Byte ranges: Safari won't play video without them
    const range = status === 200 && /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("Range") || "");
    if (range && (range[1] || range[2])) {
      const size = body.byteLength;
      let start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      let end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (start >= size || start > end) {
        h.set("Content-Range", `bytes */${size}`);
        return new Response(null, { status: 416, headers: h });
      }
      h.set("Content-Range", `bytes ${start}-${end}/${size}`);
      return new Response(request.method === "HEAD" ? null : body.slice(start, end + 1), { status: 206, headers: h });
    }
    return new Response(request.method === "HEAD" ? null : body, { status, headers: h });
  },
};
