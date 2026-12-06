/*
 * Local development server: serves site/ and runs the Netlify functions in-process,
 * storing data as JSON files under .data/ (instead of Netlify Blobs).
 *   npm run dev            → http://localhost:8888
 *   POST /__dev/reminders  → runs the scheduled reminder job once
 */
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.env.LOCAL_DATA_DIR ||= path.join(ROOT, ".data");
const PORT = Number(process.env.PORT || 8888);

const { default: api } = await import("../netlify/functions/api.mjs");
const { runReminders } = await import("../netlify/functions/reminders.mjs");

// Apply the same [[headers]] rules as production (netlify.toml), so CSP problems show up locally.
// Minimal reader for the simple `for = "..."` / `Key = "value"` shape used in this repo's netlify.toml.
const HEADER_RULES = [];
for (const block of (await fs.readFile(path.join(ROOT, "netlify.toml"), "utf8")).split("[[headers]]").slice(1)) {
  const body = block.split(/\n\[(?!headers\.values)/)[0];
  const forM = body.match(/^\s*for\s*=\s*"([^"]+)"/m);
  if (!forM) continue;
  const values = {};
  for (const m of body.split("[headers.values]")[1]?.matchAll(/^\s*([\w-]+)\s*=\s*"([^"]*)"/gm) || []) values[m[1]] = m[2];
  const re = new RegExp("^" + forM[1].replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$");
  HEADER_RULES.push({ re, values });
}
const headersFor = (p) => Object.assign({}, ...HEADER_RULES.filter((r) => r.re.test(p)).map((r) => r.values));

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".woff2": "font/woff2",
  ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".txt": "text/plain; charset=utf-8",
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname.startsWith("/api/")) {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const request = new Request(url, {
        method: req.method, headers: req.headers,
        body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks),
      });
      const response = await api(request, { ip: req.socket.remoteAddress });
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    if (url.pathname === "/__dev/reminders" && req.method === "POST") {
      const sent = await runReminders();
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ sent }));
      return;
    }
    let file = path.join(ROOT, "site", decodeURIComponent(url.pathname));
    if (!file.startsWith(path.join(ROOT, "site"))) { res.writeHead(403); res.end(); return; }
    if ((await fs.stat(file).catch(() => null))?.isDirectory()) file = path.join(file, "index.html");
    const data = await fs.readFile(file);
    res.writeHead(200, { ...headersFor(url.pathname), "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
    res.end(data);
  } catch (e) {
    if (e.code === "ENOENT") { res.writeHead(404); res.end("not found"); return; }
    console.error(e);
    res.writeHead(500); res.end("error");
  }
});
server.listen(PORT, () => console.log(`dev server: http://localhost:${PORT}  (data in ${process.env.LOCAL_DATA_DIR})`));
