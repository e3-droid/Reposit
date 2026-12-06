/*
 * Storage. In production: Netlify Blobs (strong consistency).
 * Locally (LOCAL_DATA_DIR set by tools/dev-server.mjs): JSON files on disk with the same interface.
 */
import fs from "node:fs/promises";
import path from "node:path";

function fsStore(dir) {
  const file = (key) => path.join(dir, encodeURIComponent(key) + ".json");
  return {
    async get(key) {
      try { return JSON.parse(await fs.readFile(file(key), "utf8")); } catch { return null; }
    },
    async setJSON(key, value) {
      await fs.mkdir(dir, { recursive: true });
      const tmp = file(key) + "." + process.pid + ".tmp";
      await fs.writeFile(tmp, JSON.stringify(value));
      await fs.rename(tmp, file(key));
    },
    async delete(key) { await fs.rm(file(key), { force: true }); },
    async list({ prefix = "" } = {}) {
      let names = [];
      try { names = await fs.readdir(dir); } catch { /* empty */ }
      const blobs = names.filter((n) => n.endsWith(".json")).map((n) => ({ key: decodeURIComponent(n.slice(0, -5)) }))
        .filter((b) => b.key.startsWith(prefix));
      return { blobs };
    },
  };
}

const cache = new Map();
export async function store(name) {
  if (cache.has(name)) return cache.get(name);
  let s;
  if (process.env.LOCAL_DATA_DIR) {
    s = fsStore(path.join(process.env.LOCAL_DATA_DIR, name));
  } else {
    const { getStore } = await import("@netlify/blobs");
    const b = getStore({ name, consistency: "strong" });
    s = {
      get: (key) => b.get(key, { type: "json" }),
      setJSON: (key, v) => b.setJSON(key, v),
      delete: (key) => b.delete(key),
      list: (opts) => b.list(opts),
    };
  }
  cache.set(name, s);
  return s;
}
