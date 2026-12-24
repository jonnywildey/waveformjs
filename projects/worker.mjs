// projects/worker.mjs — runs the projects API on Cloudflare. See projects/GO-LIVE.md.
import { createApi } from "./api.mjs";
import { createR2Storage } from "./r2-storage.mjs";

const MAX_JSON = 2 * 1024 * 1024;
const GB = 1024 ** 3;
const secrets = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"];
let api;

function setUp(env) {
  const missing = secrets.filter((name) => !env[name]);
  if (missing.length) throw new Error(`Missing secrets: ${missing.join(", ")}`);
  const storage = createR2Storage(env.BUCKET, {
    endpoint: env.R2_ENDPOINT || `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    bucketName: env.BUCKET_NAME,
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
  });
  return createApi(storage, { maxBytes: Number(env.MAX_BAND_GB) * GB });
}

async function answer(request, env) {
  if (!new URL(request.url).pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });
  if (Number(request.headers.get("content-length")) > MAX_JSON) return new Response("Too big", { status: 413 });
  api ??= setUp(env);
  return api(request);
}

export default {
  async fetch(request, env) {
    let response;
    try {
      response = await answer(request, env);
    } catch (err) {
      console.error(err);
      response = Response.json({ error: "Projects aren't set up properly yet" }, { status: 500 });
    }
    // The page is on another domain, so browsers need to be told it's allowed
    const headers = new Headers(response.headers);
    headers.set("vary", "Origin");
    const origin = request.headers.get("origin");
    if (origin && env.SITE_ORIGINS.split(",").map((s) => s.trim()).includes(origin)) {
      headers.set("access-control-allow-origin", origin);
      headers.set("access-control-allow-headers", "authorization, content-type");
      headers.set("access-control-allow-methods", "GET, POST");
      headers.set("access-control-max-age", "86400");
    }
    return new Response(response.body, { status: response.status, headers });
  },
};
