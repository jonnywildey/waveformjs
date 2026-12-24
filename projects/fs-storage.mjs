// projects/fs-storage.mjs — the storage interface from api.mjs on a local folder.
//
// Behaves like R2 where it matters: conditional writes, multipart uploads, and
// signed URLs that expire (served by handleStorage below, not by the API).

import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { pipeline } from "node:stream/promises";

const HOUR = 3600 * 1000;
const PREFIX = "/storage/";

export function createFsStorage(root) {
  fs.mkdirSync(root, { recursive: true });
  const secretFile = path.join(root, ".secret");
  if (!fs.existsSync(secretFile))
    fs.writeFileSync(secretFile, crypto.randomBytes(32).toString("hex"), { mode: 0o600 });
  const secret = fs.readFileSync(secretFile, "utf8");

  const resolve = (key) => {
    const full = path.resolve(root, key);
    if (!full.startsWith(path.resolve(root) + path.sep)) throw new Error("Bad key");
    return full;
  };
  const uploadDir = (uploadId) => {
    if (!/^[a-f0-9]{32}$/.test(uploadId)) throw new Error("Bad upload id");
    return resolve(`.uploads/${uploadId}`);
  };
  const etagOf = (data) => crypto.createHash("sha256").update(data).digest("hex");
  const read = (file) =>
    fsp.readFile(file).catch((e) => (e.code === "ENOENT" ? null : Promise.reject(e)));

  const sign = (query) =>
    crypto.createHmac("sha256", secret).update(query).digest("hex");
  const signedUrl = (params, ttl) => {
    const query = new URLSearchParams({ ...params, exp: Date.now() + ttl }).toString();
    return `${PREFIX}?${query}&sig=${sign(query)}`;
  };

  // Uploads must be finished against the key they were started for
  async function checkUpload(key, uploadId) {
    const stored = await read(path.join(uploadDir(uploadId), "key"));
    if (!stored || stored.toString() !== key) throw new Error("Unknown upload");
  }

  // One write at a time, so compare-then-write is atomic in this process
  let queue = Promise.resolve();
  const exclusive = (fn) => {
    const result = queue.then(fn);
    queue = result.catch(() => {});
    return result;
  };

  const storage = {
    async getJson(key) {
      const data = await read(resolve(key));
      return data && { value: JSON.parse(data), etag: etagOf(data) };
    },
    putJson: (key, value, etag) =>
      exclusive(async () => {
        const file = resolve(key);
        const current = await read(file);
        if ((current ? etagOf(current) : null) !== etag) return false;
        await fsp.mkdir(path.dirname(file), { recursive: true });
        await fsp.writeFile(file + ".tmp", JSON.stringify(value, null, 1));
        await fsp.rename(file + ".tmp", file);
        return true;
      }),
    remove: (key) => fsp.rm(resolve(key), { force: true }),
    async listDirs(prefix) {
      const entries = await fsp
        .readdir(resolve(prefix), { withFileTypes: true })
        .catch(() => []);
      return entries.filter((e) => e.isDirectory()).map((e) => e.name);
    },

    async usage(prefix) {
      const entries = await fsp.readdir(resolve(prefix), { withFileTypes: true, recursive: true });
      const files = entries.filter((e) => e.isFile()).map((e) => path.join(e.parentPath ?? e.path, e.name));
      const stats = await Promise.all(files.map((f) => fsp.stat(f).catch(() => null)));
      return stats.reduce((sum, s) => sum + (s?.size || 0), 0);
    },

    async createUpload(key) {
      const uploadId = crypto.randomBytes(16).toString("hex");
      await fsp.mkdir(uploadDir(uploadId), { recursive: true });
      await fsp.writeFile(path.join(uploadDir(uploadId), "key"), key);
      return uploadId;
    },
    async partUrl(key, uploadId, n) {
      await checkUpload(key, uploadId);
      return signedUrl({ op: "put", uploadId, n }, HOUR);
    },
    async completeUpload(key, uploadId, parts) {
      await checkUpload(key, uploadId);
      const dir = uploadDir(uploadId);
      const joined = path.join(dir, "joined");
      await fsp.writeFile(joined, "");
      for (const [i, part] of parts.entries()) {
        if (part.n !== i + 1) throw new Error("Parts out of order");
        const file = path.join(dir, String(part.n));
        const etag = await read(file + ".etag");
        if (!etag || etag.toString() !== part.etag) throw new Error(`Part ${part.n} mismatch`);
        await pipeline(fs.createReadStream(file), fs.createWriteStream(joined, { flags: "a" }));
      }
      await fsp.mkdir(path.dirname(resolve(key)), { recursive: true });
      const { size } = await fsp.stat(joined);
      await fsp.rename(joined, resolve(key));
      await fsp.rm(dir, { recursive: true, force: true });
      return size;
    },
    async abortUpload(key, uploadId) {
      await checkUpload(key, uploadId);
      await fsp.rm(uploadDir(uploadId), { recursive: true, force: true });
    },
    fileUrl: async (key, { name, type, inline }) =>
      signedUrl({ op: "get", key, name, type, inline: inline ? 1 : 0 }, 12 * HOUR),
  };

  // Stands in for R2 itself: serves the signed URLs. Returns false if not ours.
  async function handleStorage(req, res) {
    if (!req.url.startsWith(PREFIX + "?")) return false;
    const end = (status) => res.writeHead(status).end();
    const [query, sig = ""] = req.url.slice(PREFIX.length + 1).split("&sig=");
    const params = new URLSearchParams(query);
    const good = Buffer.from(sign(query));
    const given = Buffer.from(sig);
    if (good.length !== given.length || !crypto.timingSafeEqual(good, given)) return end(403), true;
    if (Date.now() > Number(params.get("exp"))) return end(403), true;

    if (params.get("op") === "put" && req.method === "PUT") {
      const file = path.join(uploadDir(params.get("uploadId")), String(Number(params.get("n"))));
      const temp = `${file}.${crypto.randomUUID()}.tmp`;
      const hash = crypto.createHash("md5");
      await pipeline(
        req,
        async function* (source) {
          for await (const chunk of source) {
            hash.update(chunk);
            yield chunk;
          }
        },
        fs.createWriteStream(temp),
      );
      const etag = `"${hash.digest("hex")}"`;
      await fsp.rename(temp, file);
      await fsp.writeFile(file + ".etag", etag);
      res.writeHead(200, { etag }).end();
      return true;
    }

    if (params.get("op") === "get" && (req.method === "GET" || req.method === "HEAD")) {
      const file = resolve(params.get("key"));
      const stat = await fsp.stat(file).catch(() => null);
      if (!stat) return end(404), true;
      const name = params.get("name");
      const inline = params.get("inline") === "1";
      const headers = {
        "content-type": params.get("type"),
        "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16))}`,
        "x-content-type-options": "nosniff",
        "accept-ranges": "bytes",
      };
      let start = 0;
      let stop = stat.size - 1;
      let status = 200;
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
      if (range && (range[1] || range[2])) {
        if (range[1]) {
          start = Number(range[1]);
          if (range[2]) stop = Math.min(stop, Number(range[2]));
        } else start = Math.max(0, stat.size - Number(range[2]));
        if (start > stop) {
          res.writeHead(416, { "content-range": `bytes */${stat.size}` }).end();
          return true;
        }
        status = 206;
        headers["content-range"] = `bytes ${start}-${stop}/${stat.size}`;
      }
      headers["content-length"] = Math.max(0, stop - start + 1);
      res.writeHead(status, headers);
      if (req.method === "HEAD" || !stat.size) return res.end(), true;
      // Browsers drop audio requests all the time when seeking; that's not an error
      await pipeline(fs.createReadStream(file, { start, end: stop }), res).catch(() => {});
      return true;
    }
    return end(405), true;
  }

  return { ...storage, handleStorage };
}
