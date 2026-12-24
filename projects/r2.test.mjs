// node --test projects/r2.test.mjs — the hosted pieces, against rclone acting as R2.
// rclone checks the signatures itself. Needs rclone; touches nothing online.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import net from "node:net";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createBand } from "./api.mjs";
import { createFsStorage } from "./fs-storage.mjs";
import { createR2Storage } from "./r2-storage.mjs";
import worker from "./worker.mjs";

const skip = spawnSync("rclone", ["version"]).status !== 0 && "rclone isn't installed";
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "band-r2-"));
const root = path.join(dir, "projects");
fs.mkdirSync(root);
const port = await new Promise((resolve) => {
  const s = net.createServer().listen(0, () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});
const endpoint = `http://127.0.0.1:${port}`;
const keys = { accessKeyId: "testkey", secretAccessKey: "testsecret" };
const server =
  !skip &&
  spawn("rclone", ["serve", "s3", dir, "--addr", `127.0.0.1:${port}`, "--auth-key", "testkey,testsecret", "--vfs-cache-mode", "full", "--cache-dir", path.join(dir, ".cache"), "--dir-cache-time", "0s", "--vfs-write-back", "0s"], { stdio: "ignore" });
for (let i = 0; server && i < 100; i++) {
  if (await fetch(endpoint).catch(() => null)) break;
  await new Promise((r) => setTimeout(r, 50));
}
test.after(() => {
  server && server.kill();
  fs.rmSync(dir, { recursive: true, force: true });
});

// The Worker's R2 binding, on the folder rclone serves
const file = (key) => path.join(root, key);
const etagOf = (data) => crypto.createHash("md5").update(data).digest("hex");
const bucket = {
  async get(key) {
    if (!fs.existsSync(file(key))) return null;
    const data = fs.readFileSync(file(key));
    return { json: async () => JSON.parse(data), etag: etagOf(data) };
  },
  async put(key, data, { onlyIf }) {
    const now = fs.existsSync(file(key)) ? etagOf(fs.readFileSync(file(key))) : null;
    if (onlyIf.get("if-none-match") === "*" && now) return null;
    if (onlyIf.has("if-match") && onlyIf.get("if-match") !== `"${now}"`) return null;
    fs.mkdirSync(path.dirname(file(key)), { recursive: true });
    fs.writeFileSync(file(key), data);
    return {};
  },
  delete: async (key) => fs.rmSync(file(key), { force: true }),
  // Two at a time, to exercise paging
  async list({ prefix, delimiter, cursor = "0" }) {
    const all = fs.readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => path.relative(root, path.join(e.parentPath ?? e.path, e.name)))
      .filter((k) => k.startsWith(prefix));
    const names = delimiter ? [...new Set(all.map((k) => prefix + k.slice(prefix.length).split("/")[0] + "/"))] : all;
    const page = names.slice(+cursor, +cursor + 2);
    return {
      objects: delimiter ? [] : page.map((key) => ({ key, size: fs.statSync(file(key)).size })),
      delimitedPrefixes: delimiter ? page : [],
      truncated: +cursor + 2 < names.length,
      cursor: String(+cursor + 2),
    };
  },
};
const storage = createR2Storage(bucket, { endpoint, bucketName: "projects", ...keys });
const env = {
  BUCKET: bucket, BUCKET_NAME: "projects", R2_ENDPOINT: endpoint, R2_ACCOUNT_ID: "x",
  R2_ACCESS_KEY_ID: keys.accessKeyId, R2_SECRET_ACCESS_KEY: keys.secretAccessKey,
  SITE_ORIGINS: "https://site.example, https://other.example", MAX_BAND_GB: String(20 / 1024), // 20 MB
};
const band = await createBand(storage, "Online");
const ask = (url, body, { origin = "https://site.example", code = band.code, method } = {}) =>
  worker.fetch(
    new Request(`https://api.example/api/${url}`, {
      method: method || (body ? "POST" : "GET"),
      headers: { origin, authorization: `Bearer ${code}` },
      body: body && JSON.stringify(body),
    }),
    env,
  );
const call = async (...args) => (await ask(...args)).json();
const MB = 1024 * 1024;

async function upload(id, bytes, name = "a (1)'é.mp3", declared = bytes.length) {
  const up = await call(`tracks/${id}/uploads`, { size: declared, kind: "file" });
  if (up.error) return up;
  const parts = [];
  for (let n = 1; (n - 1) * up.partSize < bytes.length; n++) {
    const { url } = await call(`tracks/${id}/uploads/${up.fileId}/part`, { uploadId: up.uploadId, n });
    const res = await fetch(url, { method: "PUT", body: bytes.subarray((n - 1) * up.partSize, n * up.partSize) });
    assert.equal(res.status, 200, await res.text());
    parts.push({ n, etag: res.headers.get("etag") });
  }
  const body = { uploadId: up.uploadId, parts, file: { kind: "file", name, filename: name, size: declared } };
  return { ...(await call(`tracks/${id}/uploads/${up.fileId}/complete`, body)), fileId: up.fileId, again: body };
}

test("only the site may use it from a browser, and only with the code", { skip }, async () => {
  const preflight = await ask("band", null, { method: "OPTIONS" });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "https://site.example");
  assert.match(preflight.headers.get("access-control-allow-headers"), /authorization/);
  const bad = await ask("band", null, { code: "a".repeat(24) });
  assert.equal(bad.status, 404);
  assert.equal(bad.headers.get("access-control-allow-origin"), "https://site.example");
  assert.equal((await ask("band", null, { origin: "https://evil.example" })).headers.get("access-control-allow-origin"), null);
  assert.equal((await call("band")).name, "Online");
});

test("uploads in parts and downloads with signed URLs", { skip }, async () => {
  const track = await call("tracks", { title: "Idea" });
  const bytes = crypto.randomBytes(17 * MB); // two parts
  const done = await upload(track.id, bytes, undefined, 5);
  assert.equal(done.error, undefined);
  assert.equal(done.files[0].size, bytes.length, "the real size, not the claimed one");
  const { url, downloadUrl } = done.files[0];
  assert.ok(Buffer.from(await (await fetch(url)).arrayBuffer()).equals(bytes));
  const part = await fetch(url, { headers: { range: "bytes=10-19" } });
  // (rclone answers 200 rather than 206)
  assert.ok(Buffer.from(await part.arrayBuffer()).equals(bytes.subarray(10, 20)));
  assert.match(decodeURIComponent(downloadUrl), /attachment; filename\*=UTF-8''a%20%281%29%27%C3%A9\.mp3/);
  assert.match(decodeURIComponent(url), /inline;.*response-content-type=audio\/mpeg/);
  assert.equal((await call(`tracks/${track.id}`)).files[0].url, url, "stable, so browsers can cache it");
  assert.equal((await fetch(url.replace("inline", "attachment"))).status, 403, "changed URLs are refused");
  // Same request again, as after a lost answer
  const retry = await call(`tracks/${track.id}/uploads/${done.fileId}/complete`, done.again);
  assert.equal(retry.files.length, 1);

  assert.match((await upload(track.id, Buffer.alloc(4 * MB))).error, /enough space/);
  assert.match((await upload(track.id, Buffer.alloc(4 * MB), "liar.bin", 1)).error, /enough space/);
  assert.ok((await storage.usage(`bands/${band.id}/`)) < 18 * MB, "the refused file was removed");
});

test("cancelled uploads and bad part lists", { skip }, async () => {
  const uploadId = await storage.createUpload("bands/x/files/y");
  await assert.rejects(storage.completeUpload("bands/x/files/y", uploadId, [{ n: 1, etag: "</ETag>" }]), /Bad parts/);
  await storage.abortUpload("bands/x/files/y", uploadId);
  await assert.rejects(storage.completeUpload("bands/x/files/y", uploadId, [{ n: 1, etag: "abc" }]), /R2 POST/);
});

test("two people saving at once both get kept", { skip }, async () => {
  const track = await call("tracks", { title: "Busy" });
  const add = (time) => call(`tracks/${track.id}/edit`, { op: "add", type: "comments", fields: { text: "x", time, mixId: "m" } });
  assert.match((await add(1)).error, /mix/);
  await Promise.all(Array.from({ length: 5 }, (_, i) => call(`tracks/${track.id}/edit`, { op: "rename", title: `T${i}` })));
  assert.equal((await call(`tracks/${track.id}`)).names.length, 6);
  assert.equal((await call("band")).tracks.length, 2);
});

test("publish copies a band once, and online bands can be managed", { skip }, async () => {
  const data = path.join(dir, "local-data");
  const mine = await createBand(createFsStorage(data), "From Mac");
  fs.mkdirSync(path.join(data, "bands", mine.id, "tracks/t1/files"), { recursive: true });
  fs.writeFileSync(path.join(data, "bands", mine.id, "tracks/t1/files/f1"), "bytes");
  const cli = (...args) =>
    new Promise((resolve) => {
      const p = spawn(process.execPath, [path.join(here, "cli.mjs"), ...args], {
        env: {
          // Straight to the folder: rclone's own S3 client and server stall on each other at times
          ...process.env, BAND_DATA: data, BAND_REMOTE: root, SITE_URL: "https://site.example",
        },
      });
      let out = "";
      for (const s of [p.stdout, p.stderr]) s.on("data", (d) => (out += d));
      p.on("close", (status) => resolve({ status, out }));
    });
  const first = await cli("publish", mine.id);
  assert.equal(first.status, 0, first.out);
  assert.ok(first.out.includes(`https://site.example/projects.html#${mine.code}`));
  assert.equal(fs.readFileSync(file(`bands/${mine.id}/tracks/t1/files/f1`), "utf8"), "bytes");
  assert.equal((await call("band", null, { code: mine.code })).name, "From Mac");
  const second = await cli("publish", mine.id);
  assert.equal(second.status, 1);
  assert.match(second.out, /already online/);

  assert.match((await cli("list", "--online")).out, /From Mac/);
  assert.equal((await cli("reset-link", mine.id, "--online")).status, 0);
  assert.equal((await ask("band", null, { code: mine.code })).status, 404);
  const made = await cli("new", "Fresh", "--online");
  const code = /#(\w{24})/.exec(made.out)?.[1];
  assert.equal((await call("band", null, { code })).name, "Fresh");
});
