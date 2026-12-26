// projects/api.mjs — the projects API, independent of where it runs.
//
// Takes a standard Request and returns a standard Response, and only touches
// storage through the small interface below. projects/server.mjs runs it locally on
// top of a folder; projects/worker.mjs runs it on Cloudflare on top of R2.
//
// Storage interface:
//   getJson(key)                     → { value, etag } | null
//   putJson(key, value, etag|null)   → false if the stored etag no longer matches
//                                      (null means "must not exist yet")
//   remove(key)
//   listDirs(prefix)                 → names directly under prefix
//   usage(prefix)                    → bytes stored under prefix
//   createUpload(key)                → uploadId
//   partUrl(key, uploadId, n)        → short-lived URL the browser PUTs a part to
//   completeUpload(key, uploadId, [{ n, etag }]) → size in bytes
//   abortUpload(key, uploadId)
//   fileUrl(key, { name, type, inline }) → short-lived URL the browser GETs
//
// Layout:
//   links/<code>.json                      → { bandId }   (the secret link)
//   bands/<bandId>/band.json               → { id, name, code }
//   bands/<bandId>/projects/<id>/project.json → title and artwork of a project
//   bands/<bandId>/tracks/<id>/track.json  → everything about a track
//   bands/<bandId>/<tracks|projects>/<id>/files/<id> → uploaded bytes
//
// Tracks point at their project (projectId, or null). Stems, markers and comments
// belong to one mix (mixId), because lengths and arrangements change between mixes.

export const MAX_STEMS = 8;
const MB = 1024 * 1024;
const MAX_FILE = 200 * 1024 * MB;
const ID_RE = /^[a-z0-9]{12,40}$/;
const MAX_LYRICS_VERSIONS = 100;
const KINDS = ["mix", "stem", "file", "artwork"];
const STEM_STATUS = ["final", "placeholder"];

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => {
  throw new HttpError(status, message);
};

// Only these open in the browser; anything else downloads
const INLINE_TYPES = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  pdf: "application/pdf",
  txt: "text/plain; charset=utf-8",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
};
function urlOptions(name, inline) {
  const type = INLINE_TYPES[/\.(\w+)$/.exec(name)?.[1].toLowerCase()];
  return { name, type: type || "application/octet-stream", inline: inline && !!type };
}

export function newId(length = 16) {
  const alphabet = "abcdefghijkmnpqrstuvwxyz23456789"; // 32 characters, no lookalikes
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => alphabet[b % 32]).join("");
}

const now = () => new Date().toISOString();
const DOC_NAMES = { tracks: "track", projects: "project" };
const docKey = (bandId, type, id) => `bands/${bandId}/${type}/${id}/${DOC_NAMES[type]}.json`;
const fileKey = (bandId, type, id, fileId) => `bands/${bandId}/${type}/${id}/files/${fileId}`;

// Fill in what tracks saved by earlier versions don't have
function upgrade(track) {
  const all = track.files.filter((f) => f.kind === "mix");
  const fallback = (all.filter((f) => !f.deletedAt).pop() || all.at(-1))?.id ?? null;
  track.projectId ??= null;
  track.lyricsHistory ??= [];
  track.todos ??= [];
  track.names ??= [{ title: track.title, by: track.by, at: track.createdAt }];
  for (const f of track.files) if (f.kind === "stem") f.mixId ??= fallback;
  for (const m of track.markers) m.mixId ??= fallback;
  for (const c of track.comments) {
    c.mixId ??= c.source && c.source !== "stems" ? c.source : fallback;
    delete c.source;
  }
  return track;
}

// ── Validation ──────────────────────────────────────────────────────────────

const text = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const required = (v, max, what) => text(v, max) || fail(400, `${what} can't be empty`);
const seconds = (v) =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : fail(400, "Bad time");
const oneOf = (list, v, what) => (list.includes(v) ? v : fail(400, `Bad ${what}`));

const colour = (v) => (/^#[0-9a-f]{6}$/i.test(v) ? v : fail(400, "Bad colour"));

// A calendar day, "2026-12-24", that really exists
const day = (v) =>
  typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v) && new Date(v).toJSON()?.startsWith(v)
    ? v
    : fail(400, "Bad date");

// Which fields clients may set, per collection
const FIELDS = {
  files: {
    name: (v) => required(v, 200, "Name"),
    description: (v) => text(v, 4000),
    date: day,
    status: (v) => oneOf(STEM_STATUS, v, "status"),
    bpm: (v) =>
      v === null || (Number.isFinite(v) && v >= 20 && v <= 400)
        ? v
        : fail(400, "Tempo needs to be between 20 and 400 BPM"),
  },
  comments: {
    text: (v) => required(v, 4000, "Comment"),
    time: seconds,
    done: (v) => v === true,
  },
  markers: { name: (v) => required(v, 100, "Marker name"), time: seconds },
  // Named running orders, on projects
  orders: {
    name: (v) => required(v, 100, "Name"),
    trackIds: (v) =>
      Array.isArray(v) && v.length <= 1000 && v.every((id) => typeof id === "string" && ID_RE.test(id))
        ? [...new Set(v)]
        : fail(400, "Bad order"),
  },
  todos: { text: (v) => required(v, 500, "To-do"), done: (v) => v === true },
};

function pick(type, fields) {
  const out = {};
  for (const [name, clean] of Object.entries(FIELDS[type])) {
    if (fields && fields[name] !== undefined) out[name] = clean(fields[name]);
  }
  return out;
}

// A comment that's just an emoji (releases/projects.js has the same rule)
const isReaction = ({ text: t }) =>
  t.length <= 8 && /\p{Extended_Pictographic}/u.test(t) && !/[\p{L}\p{N}]/u.test(t);
const live = (items) => items.filter((i) => !i.deletedAt);
const checkStems = (track, mixId) => {
  const inMix = live(track.files).filter((f) => f.kind === "stem" && f.mixId === mixId);
  if (inMix.length >= MAX_STEMS)
    fail(409, `A mix can have up to ${MAX_STEMS} stems. Delete one first.`);
};
const checkMix = (track, mixId) =>
  live(track.files).some((f) => f.kind === "mix" && f.id === mixId)
    ? mixId
    : fail(400, "That mix doesn't exist any more");

function cleanFile(id, input, by) {
  const kind = oneOf(KINDS, input.kind, "kind");
  const file = {
    id,
    kind,
    name: required(input.name, 200, "Name"),
    filename: required(input.filename, 200, "Filename"),
    description: text(input.description, 4000),
    size: seconds(input.size),
    by,
    createdAt: now(),
    date: day(input.date ?? now().slice(0, 10)), // when it was made, chosen by the uploader
  };
  if (kind !== "file") {
    file.duration = seconds(input.duration);
    file.peaks = (Array.isArray(input.peaks) ? input.peaks : [])
      .slice(0, 1000)
      .map((p) => Math.max(0, Math.min(100, Math.round(Number(p) || 0))));
  }
  if (kind === "stem") file.mixId = text(input.mixId, 40);
  if (kind === "stem") file.status = oneOf(STEM_STATUS, input.status || "final", "status");
  return file;
}

// ── Track edits: each is a function that mutates the current track ──────────

const PROJECT_OPS = ["rename", "delete", "restore", "theme", "removeArtwork"];
const ORDER_OPS = ["add", "update", "delete", "restore"];

function applyOp(track, op, by, type) {
  const allowed = op.type === "orders" ? ORDER_OPS : op.type === undefined ? PROJECT_OPS : [];
  if (type === "projects" && !allowed.includes(op.op)) fail(400, "Unknown edit");
  const items = op.type === undefined ? null : FIELDS[op.type] && track[op.type];
  if (items === undefined || items === false) fail(400, "Bad type");
  const target = () => items.find((i) => i.id === op.id) || fail(404, "Not found");

  switch (op.op) {
    case "rename":
      track.title = required(op.title, 200, "Title");
      // Tracks remember every name they've had, oldest first
      if (type === "tracks" && track.names.at(-1).title !== track.title)
        track.names.push({ title: track.title, by, at: now() });
      return;
    case "lyrics":
      if (op.baseRev !== track.lyrics.rev)
        fail(409, `${track.lyrics.by || "Someone"} changed the lyrics while you were editing`);
      if (track.lyrics.rev) track.lyricsHistory.push(track.lyrics);
      track.lyricsHistory = track.lyricsHistory.slice(-MAX_LYRICS_VERSIONS);
      track.lyrics = {
        text: String(op.text ?? "").slice(0, 100000),
        rev: track.lyrics.rev + 1,
        by,
        updatedAt: now(),
      };
      return;
    case "move":
      track.projectId = op.projectId || null; // checked in route()
      return;
    case "theme":
      if (!track.artwork) fail(400, "Add artwork first");
      Object.assign(track.artwork, { accent: colour(op.accent), panel: colour(op.panel) });
      return;
    case "removeArtwork":
      track.artwork = null;
      return;
    case "copyMarkers": {
      const to = checkMix(track, op.to);
      const copies = live(track.markers).filter((m) => m.mixId === op.from);
      track.markers.push(...copies.map((m) => ({ ...m, id: newId(), mixId: to })));
      return;
    }
    case "add": {
      const item = { id: newId(), ...pick(op.type, op.fields), by, createdAt: now() };
      if (op.type === "comments") {
        if (item.text === undefined || item.time === undefined) fail(400, "Incomplete comment");
      } else if (op.type === "markers") {
        if (item.name === undefined || item.time === undefined) fail(400, "Incomplete marker");
      } else if (op.type === "todos") {
        if (item.text === undefined) fail(400, "Incomplete to-do");
      } else if (op.type === "orders") {
        if (item.name === undefined || item.trackIds === undefined) fail(400, "Incomplete order");
      } else fail(400, "Files are added by uploading");
      // Comments and markers belong to a mix
      if (op.type === "comments" || op.type === "markers") item.mixId = checkMix(track, op.fields?.mixId);
      items.push(item);
      return;
    }
    case "update":
      if (!items) fail(400, "Bad type");
      Object.assign(target(), pick(op.type, op.fields));
      return;
    case "delete":
      if (type === "tracks" && !items) fail(400, "Tracks can't be deleted");
      Object.assign(items ? target() : track, { deletedAt: now(), deletedBy: by });
      return;
    case "restore": {
      const item = items ? target() : track;
      if (item.deletedAt && item.kind === "stem") checkStems(track, item.mixId);
      delete item.deletedAt;
      delete item.deletedBy;
      return;
    }
    default:
      fail(400, "Unknown edit");
  }
}

// ── API ─────────────────────────────────────────────────────────────────────

export async function createBand(storage, name) {
  const band = { id: newId(), name, code: newId(24), createdAt: now() };
  await storage.putJson(`bands/${band.id}/band.json`, band, null);
  await storage.putJson(`links/${band.code}.json`, { bandId: band.id }, null);
  return band;
}

export async function listBands(storage) {
  const ids = await storage.listDirs("bands/");
  const bands = await Promise.all(ids.map((id) => storage.getJson(`bands/${id}/band.json`)));
  return bands.filter(Boolean).map((b) => b.value);
}

export async function renameBand(storage, bandId, name) {
  const key = `bands/${bandId}/band.json`;
  const found = await storage.getJson(key);
  if (!found) throw new Error("No band with that id");
  const band = { ...found.value, name };
  if (!(await storage.putJson(key, band, found.etag)))
    throw new Error("Band changed at the same time, try again");
  return band;
}

// Gives the band a new secret link; the old one stops working
export async function resetLink(storage, bandId) {
  const key = `bands/${bandId}/band.json`;
  const found = await storage.getJson(key);
  if (!found) throw new Error("No band with that id");
  const code = newId(24);
  await storage.putJson(`links/${code}.json`, { bandId }, null);
  if (!(await storage.putJson(key, { ...found.value, code }, found.etag)))
    throw new Error("Band changed at the same time, try again");
  await storage.remove(`links/${found.value.code}.json`);
  return { ...found.value, code };
}

// maxBytes: how much one band can store, deleted files included
export function createApi(storage, { maxBytes = Infinity } = {}) {
  async function checkSpace(bandId, extra = 0) {
    if (maxBytes === Infinity) return;
    if (!(maxBytes > 0)) throw new Error("Bad maxBytes");
    if ((await storage.usage(`bands/${bandId}/`)) + extra > maxBytes)
      fail(413, `There isn't enough space left. Each band has ${+(maxBytes / 1024 / MB).toFixed(1)} GB.`);
  }

  async function authorise(request) {
    const code = (request.headers.get("authorization") || "").replace(/^Bearer /, "");
    if (!ID_RE.test(code)) fail(404, "Nothing here");
    const link = await storage.getJson(`links/${code}.json`);
    const band = link && (await storage.getJson(`bands/${link.value.bandId}/band.json`));
    if (!band) fail(404, "Nothing here");
    return band.value;
  }

  async function readDoc(bandId, type, id) {
    const found = await storage.getJson(docKey(bandId, type, id));
    if (!found) fail(404, "Not found");
    if (type === "tracks") upgrade(found.value);
    else found.value.orders ??= [];
    return found;
  }

  // Read, change, write back only if nobody else wrote in between; else retry
  async function editDoc(bandId, type, id, change) {
    for (let attempt = 0; attempt < 12; attempt++) {
      const { value: doc, etag } = await readDoc(bandId, type, id);
      if (change(doc) === false) return doc;
      doc.rev++;
      doc.updatedAt = now();
      if (await storage.putJson(docKey(bandId, type, id), doc, etag)) return doc;
      await new Promise((r) => setTimeout(r, Math.random() * 80 * (attempt + 1)));
    }
    fail(503, "Too many people saving at once, try again");
  }

  async function withArtwork(bandId, type, doc) {
    if (!doc.artwork) return { ...doc, artwork: null };
    const key = fileKey(bandId, type, doc.id, doc.artwork.id);
    const url = await storage.fileUrl(key, urlOptions("artwork.jpg", true));
    return { ...doc, artwork: { ...doc.artwork, url } };
  }

  async function present(bandId, type, doc) {
    const out = await withArtwork(bandId, type, doc);
    if (type === "projects") return out;
    out.files = await Promise.all(
      doc.files.map(async (f) => {
        if (f.deletedAt) return f;
        const key = fileKey(bandId, type, doc.id, f.id);
        return {
          ...f,
          url: await storage.fileUrl(key, urlOptions(f.filename, true)),
          downloadUrl: await storage.fileUrl(key, urlOptions(f.filename, false)),
        };
      }),
    );
    // Old lyrics are fetched one at a time, not sent with every refresh
    out.lyricsHistory = doc.lyricsHistory.map(({ text: _, ...version }) => version);
    const parent = doc.projectId && (await storage.getJson(docKey(bandId, "projects", doc.projectId)));
    out.project =
      parent && !parent.value.deletedAt ? await withArtwork(bandId, "projects", parent.value) : null;
    return out;
  }

  async function readAll(bandId, type) {
    const ids = await storage.listDirs(`bands/${bandId}/${type}/`);
    const found = await Promise.all(ids.map((id) => storage.getJson(docKey(bandId, type, id))));
    const docs = found.filter(Boolean).map((f) => f.value);
    const shown = await Promise.all(docs.map((d) => withArtwork(bandId, type, d)));
    return shown.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async function route(request) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api\//, "").split("/");
    const method = request.method;
    const band = await authorise(request);
    let body = {};
    if (method === "POST") {
      body = await request.json().catch(() => fail(400, "Bad request"));
      if (!body || typeof body !== "object") fail(400, "Bad request");
    }
    const by = text(body.by, 60) || "Someone";

    if (path[0] === "band" && path.length === 1 && method === "GET") {
      const [projects, tracks] = await Promise.all([
        readAll(band.id, "projects"),
        readAll(band.id, "tracks"),
      ]);
      const count = (items, test) => live(items).filter(test).length;
      return {
        name: band.name,
        projects,
        tracks: tracks.map((t) => ({
          id: t.id,
          title: t.title,
          projectId: t.projectId ?? null,
          artwork: t.artwork,
          updatedAt: t.updatedAt,
          mixes: count(t.files, (f) => f.kind === "mix"),
          files: count(t.files, (f) => f.kind === "file"),
          comments: count(t.comments, (c) => !c.done && !isReaction(c)),
          todos: count(t.todos ?? [], (d) => !d.done),
        })),
      };
    }

    const [type, id] = path;
    if (!Object.hasOwn(DOC_NAMES, type)) fail(404, "Not found");
    const checkProject = async (projectId) => {
      if (!projectId) return null;
      if (!ID_RE.test(projectId)) fail(400, "Bad project");
      const project = (await readDoc(band.id, "projects", projectId)).value;
      return project.deletedAt ? fail(400, "That project has been deleted") : projectId;
    };

    if (path.length === 1 && method === "POST") {
      const doc = {
        id: newId(),
        title: required(body.title, 200, "Title"),
        rev: 1,
        createdAt: now(),
        updatedAt: now(),
        by,
        artwork: null,
      };
      if (type === "tracks")
        Object.assign(doc, {
          projectId: await checkProject(body.projectId),
          lyrics: { text: "", rev: 0 },
          lyricsHistory: [],
          names: [{ title: doc.title, by, at: doc.createdAt }],
          files: [],
          markers: [],
          comments: [],
          todos: [],
        });
      else doc.orders = [];
      await storage.putJson(docKey(band.id, type, doc.id), doc, null);
      return doc;
    }

    if (!ID_RE.test(id || "")) fail(404, "Not found");

    if (path.length === 2 && method === "GET")
      return present(band.id, type, (await readDoc(band.id, type, id)).value);

    if (type === "tracks" && path.length === 4 && path[2] === "lyrics" && method === "GET") {
      const { value: track } = await readDoc(band.id, type, id);
      const versions = [...track.lyricsHistory, track.lyrics];
      return versions.find((v) => String(v.rev) === path[3]) || fail(404, "Not found");
    }

    if (path.length === 3 && path[2] === "edit" && method === "POST") {
      if (body.op === "move") await checkProject(body.projectId);
      const doc = await editDoc(band.id, type, id, (d) => applyOp(d, body, by, type));
      return present(band.id, type, doc);
    }

    if (path[2] === "uploads" && method === "POST") {
      const checkKind = (doc, kind, mixId) => {
        if (type === "projects" && kind !== "artwork") fail(400, "Projects only hold artwork");
        if (kind === "stem") checkStems(doc, checkMix(doc, mixId));
      };
      if (path.length === 3) {
        const { value: doc } = await readDoc(band.id, type, id);
        const size = seconds(body.size);
        if (size > MAX_FILE) fail(413, "That file is too big");
        checkKind(doc, oneOf(KINDS, body.kind, "kind"), body.mixId);
        await checkSpace(band.id, size);
        const fileId = newId();
        // S3/R2 allow 10,000 equal-sized parts of at least 5 MB
        const partSize = Math.max(16 * MB, Math.ceil(size / 9000 / MB) * MB);
        const uploadId = await storage.createUpload(fileKey(band.id, type, id, fileId));
        return { fileId, uploadId, partSize };
      }
      const fileId = path[3];
      const uploadId = body.uploadId;
      if (!ID_RE.test(fileId) || typeof uploadId !== "string") fail(400, "Bad upload");
      const key = fileKey(band.id, type, id, fileId);
      if (path[4] === "part") {
        if (!Number.isInteger(body.n) || body.n < 1 || body.n > 10000) fail(400, "Bad part");
        return { url: await storage.partUrl(key, uploadId, body.n) };
      }
      if (path[4] === "abort") {
        await storage.abortUpload(key, uploadId);
        return {};
      }
      if (path[4] === "complete") {
        const input = body.file || {};
        const file =
          input.kind === "artwork"
            ? { id: fileId, kind: "artwork", accent: colour(input.accent), panel: colour(input.panel) }
            : cleanFile(fileId, input, by);
        const has = (d) => d.artwork?.id === fileId || !!d.files?.some((f) => f.id === fileId);
        const { value: before } = await readDoc(band.id, type, id);
        if (!has(before)) {
          checkKind(before, file.kind, file.mixId);
          if (!Array.isArray(body.parts)) fail(400, "Bad parts");
          // Trust the stored size, not the one the browser gave
          file.size = await storage.completeUpload(key, uploadId, body.parts);
          await checkSpace(band.id).catch(async (err) => {
            await storage.remove(key);
            throw err;
          });
        }
        const doc = await editDoc(band.id, type, id, (d) => {
          if (has(d)) return false; // a retried request that already worked
          checkKind(d, file.kind, file.mixId);
          if (file.kind === "artwork") d.artwork = file;
          else {
            // A new mix is most likely the same tempo as the last one
            if (file.kind === "mix")
              file.bpm = live(d.files).filter((f) => f.kind === "mix").pop()?.bpm ?? null;
            d.files.push(file);
          }
        });
        return present(band.id, type, doc);
      }
    }
    fail(404, "Not found");
  }

  return async function handle(request) {
    const headers = { "content-type": "application/json", "cache-control": "no-store" };
    try {
      return new Response(JSON.stringify(await route(request)), { headers });
    } catch (err) {
      if (!(err instanceof HttpError)) console.error(err);
      const status = err.status || 500;
      const error = err.status ? err.message : "Something went wrong";
      return new Response(JSON.stringify({ error }), { status, headers });
    }
  };
}
