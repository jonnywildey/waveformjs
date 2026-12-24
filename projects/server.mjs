#!/usr/bin/env node
// projects/server.mjs — run the projects page locally. No dependencies, Node 18+.
//
//   node projects/server.mjs            http://localhost:8090 (PORT=… to change)
//
// Serves releases/, the API, and a local stand-in for R2. Everything is saved in
// the gitignored projects-data/ folder. A "Test Band" is made on the first run.

import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream/promises";
import { createApi, createBand, listBands } from "./api.mjs";
import { createFsStorage } from "./fs-storage.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = path.join(ROOT, "releases");
const PORT = Number(process.env.PORT || 8090);
const MAX_JSON = 2 * 1024 * 1024;
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
};

const storage = createFsStorage(process.env.BAND_DATA || path.join(ROOT, "projects-data"));
const api = createApi(storage);

async function serveApi(req, res) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_JSON) return res.writeHead(413).end();
    chunks.push(chunk);
  }
  const response = await api(
    new Request(`http://localhost${req.url}`, {
      method: req.method,
      headers: { authorization: req.headers.authorization || "" },
      body: req.method === "POST" ? Buffer.concat(chunks) : undefined,
    }),
  );
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(await response.text());
}

async function serveSite(req, res) {
  const pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  const file = path.join(SITE, pathname === "/" ? "index.html" : pathname);
  const stat = file.startsWith(SITE + path.sep) && fs.statSync(file, { throwIfNoEntry: false });
  if (!stat || !stat.isFile()) return res.writeHead(404).end("Not found");
  res.writeHead(200, {
    "content-type": TYPES[path.extname(file)] || "application/octet-stream",
    "cache-control": "no-cache",
  });
  await pipeline(fs.createReadStream(file), res).catch(() => {});
}

const server = http.createServer(async (req, res) => {
  try {
    if (await storage.handleStorage(req, res)) return;
    if (req.url.startsWith("/api/")) await serveApi(req, res);
    else await serveSite(req, res);
  } catch (err) {
    console.error(err.message);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});
server.requestTimeout = 0; // big uploads on slow connections

server.listen(PORT, async () => {
  if (!(await listBands(storage)).length) await createBand(storage, "Test Band");
  const lan = Object.values(os.networkInterfaces())
    .flat()
    .find((i) => i.family === "IPv4" && !i.internal);
  for (const band of await listBands(storage)) {
    console.log(`\n${band.name}`);
    console.log(`  here:   http://localhost:${PORT}/projects.html#${band.code}`);
    if (lan) console.log(`  phone:  http://${lan.address}:${PORT}/projects.html#${band.code}`);
  }
  console.log("\nCtrl+C to stop");
});
