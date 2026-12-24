// projects/r2-storage.mjs — the storage interface from api.mjs on Cloudflare R2.
//
// The JSON goes through the Worker's R2 binding (`bucket`). File bytes never pass
// through the Worker: browsers use signed URLs to R2's S3 address, made here.

const HOUR = 3600;
const encoder = new TextEncoder();
const hex = (buffer) =>
  Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");
const sha256 = async (s) => hex(await crypto.subtle.digest("SHA-256", encoder.encode(s)));
async function hmac(key, message) {
  const raw = typeof key === "string" ? encoder.encode(key) : key;
  const k = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", k, encoder.encode(message));
}
const encode = (s) =>
  encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

// Signs S3 requests as URLs (AWS Signature v4, query string form)
function createSigner({ endpoint, bucketName, accessKeyId, secretAccessKey }) {
  const { origin, host } = new URL(endpoint);
  let cached = {}; // the signing key only changes once a day

  return async function sign(method, key, query, ttl, at = Date.now()) {
    const stamp = new Date(at).toISOString().replace(/[-:]|\.\d+/g, "");
    const day = stamp.slice(0, 8);
    const scope = `${day}/auto/s3/aws4_request`;
    if (cached.day !== day) {
      let k = await hmac(`AWS4${secretAccessKey}`, day);
      for (const part of ["auto", "s3", "aws4_request"]) k = await hmac(k, part);
      cached = { day, key: k };
    }
    const path = `/${bucketName}/${key.split("/").map(encode).join("/")}`;
    const search = Object.entries({
      ...query,
      "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
      "X-Amz-Credential": `${accessKeyId}/${scope}`,
      "X-Amz-Date": stamp,
      "X-Amz-Expires": String(ttl),
      "X-Amz-SignedHeaders": "host",
    })
      .map(([k, v]) => `${encode(k)}=${encode(String(v))}`)
      .sort()
      .join("&");
    const canonical = `${method}\n${path}\n${search}\nhost:${host}\n\nhost\nUNSIGNED-PAYLOAD`;
    const toSign = `AWS4-HMAC-SHA256\n${stamp}\n${scope}\n${await sha256(canonical)}`;
    return `${origin}${path}?${search}&X-Amz-Signature=${hex(await hmac(cached.key, toSign))}`;
  };
}

export function createR2Storage(bucket, options) {
  const sign = createSigner(options);

  async function s3(method, key, query, body) {
    const res = await fetch(await sign(method, key, query, 300), { method, body });
    const text = await res.text();
    // Finishing an upload can answer 200 and still contain an error
    if (!res.ok || text.includes("<Error>"))
      throw new Error(`R2 ${method} ${res.status}: ${/<Code>(.*?)<\/Code>/.exec(text)?.[1] || "failed"}`);
    return { text, headers: res.headers };
  }

  async function* list(prefix, delimiter) {
    let cursor;
    do {
      const page = await bucket.list({ prefix, delimiter, cursor });
      yield page;
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  }

  return {
    async getJson(key) {
      const object = await bucket.get(key);
      return object && { value: await object.json(), etag: object.etag };
    },
    async putJson(key, value, etag) {
      const onlyIf = new Headers(etag === null ? { "if-none-match": "*" } : { "if-match": `"${etag}"` });
      try {
        const saved = await bucket.put(key, JSON.stringify(value), {
          onlyIf,
          httpMetadata: { contentType: "application/json" },
        });
        return saved !== null;
      } catch (err) {
        // R2 limits how often one object is written; count it as a clash, so it's retried
        if (/10058|429|request rate/i.test(err.message)) return false;
        throw err;
      }
    },
    remove: (key) => bucket.delete(key),
    async listDirs(prefix) {
      const names = [];
      for await (const page of list(prefix, "/"))
        names.push(...page.delimitedPrefixes.map((p) => p.slice(prefix.length, -1)));
      return names;
    },
    async usage(prefix) {
      let bytes = 0;
      for await (const page of list(prefix)) for (const o of page.objects) bytes += o.size;
      return bytes;
    },

    async createUpload(key) {
      const { text } = await s3("POST", key, { uploads: "" });
      return /<UploadId>(.*?)<\/UploadId>/.exec(text)[1];
    },
    partUrl: (key, uploadId, n) => sign("PUT", key, { partNumber: n, uploadId }, HOUR),
    async completeUpload(key, uploadId, parts) {
      const xml = parts
        .map(({ n, etag }) => {
          const clean = String(etag).replaceAll('"', "");
          if (!Number.isInteger(n) || !/^[\w-]+$/.test(clean)) throw new Error("Bad parts");
          return `<Part><PartNumber>${n}</PartNumber><ETag>"${clean}"</ETag></Part>`;
        })
        .join("");
      let failed = null;
      await s3("POST", key, { uploadId }, `<CompleteMultipartUpload>${xml}</CompleteMultipartUpload>`)
        .catch((err) => (failed = err));
      // If it's there anyway, an earlier try worked but its answer got lost
      const head = await s3("HEAD", key, {}).catch((err) => {
        throw failed || err;
      });
      return Number(head.headers.get("content-length"));
    },
    async abortUpload(key, uploadId) {
      await s3("DELETE", key, { uploadId });
    },

    // The same URL for up to an hour, so browsers can reuse what they've downloaded
    fileUrl: (key, { name, type, inline }) =>
      sign(
        "GET",
        key,
        {
          "response-content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encode(name)}`,
          "response-content-type": type,
        },
        13 * HOUR,
        Math.floor(Date.now() / (HOUR * 1000)) * HOUR * 1000,
      ),
  };
}
