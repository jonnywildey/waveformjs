// node --test projects/test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { createHash } from "node:crypto";
import { createApi, createBand, renameBand, resetLink, MAX_STEMS } from "./api.mjs";
import { createFsStorage } from "./fs-storage.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "band-test-"));
const storage = createFsStorage(dir);
const api = createApi(storage);
const server = http.createServer((q, s) => storage.handleStorage(q, s));
await new Promise((r) => server.listen(0, r));
const origin = `http://localhost:${server.address().port}`;
test.after(() => {
  server.close();
  fs.rmSync(dir, { recursive: true });
});

let band = await createBand(storage, "Testers");
const call = async (url, body, code = band.code) => {
  const res = await api(
    new Request(`http://x/api/${url}`, {
      method: body ? "POST" : "GET",
      headers: { authorization: `Bearer ${code}` },
      body: body && JSON.stringify(body),
    }),
  );
  return { status: res.status, ...(await res.json()) };
};
const track = () => call("tracks", { title: "Idea", by: "Jo" });
const edit = (id, body) => call(`tracks/${id}/edit`, { by: "Jo", ...body });

async function upload(id, { kind = "file", name = "a.bin", chunks = ["hello"], mixId, ...extra } = {}) {
  const size = chunks.join("").length;
  const up = await call(`tracks/${id}/uploads`, { size, kind, mixId });
  if (up.status !== 200) return up;
  const parts = [];
  for (const [i, chunk] of chunks.entries()) {
    const { url } = await call(`tracks/${id}/uploads/${up.fileId}/part`, {
      uploadId: up.uploadId,
      n: i + 1,
    });
    const res = await fetch(origin + url, { method: "PUT", body: chunk });
    parts.push({ n: i + 1, etag: res.headers.get("etag") });
  }
  const file = { kind, name, filename: name, size, duration: 1, peaks: [1, 2], mixId, ...extra };
  return call(`tracks/${id}/uploads/${up.fileId}/complete`, { uploadId: up.uploadId, parts, file });
}

test("wrong or missing code gets nothing", async () => {
  assert.equal((await call("band", null, "")).status, 404);
  assert.equal((await call("band", null, "a".repeat(24))).status, 404);
  assert.equal((await call("band", null, "../bands/x")).status, 404);
});

test("one band can't reach another band's track", async () => {
  const { id } = await track();
  const other = await createBand(storage, "Others");
  assert.equal((await call(`tracks/${id}`, null, other.code)).status, 404);
});

test("rename keeps the id", async () => {
  const { id } = await track();
  assert.equal((await edit(id, { op: "rename", title: "Real name" })).title, "Real name");
  assert.equal((await call(`tracks/${id}`)).title, "Real name");
  assert.equal((await edit(id, { op: "rename", title: "  " })).status, 400);
});

const mixFor = async (id) => (await upload(id, { kind: "mix", name: "a.mp3" })).files.at(-1).id;

test("tracks remember their names and can't be deleted", async () => {
  const { id } = await track();
  await edit(id, { op: "rename", title: "Second", by: "Ed" });
  await edit(id, { op: "rename", title: "Second", by: "Ed" });
  const { names } = await edit(id, { op: "rename", title: "Third" });
  assert.deepEqual(names.map((n) => [n.title, n.by]), [["Idea", "Jo"], ["Second", "Ed"], ["Third", "Jo"]]);
  assert.equal((await edit(id, { op: "delete" })).status, 400);
  assert.equal((await call(`tracks/${id}`)).title, "Third");
});

test("simultaneous edits are all kept", async () => {
  const { id } = await track();
  const mixId = await mixFor(id);
  const results = await Promise.all(
    Array.from({ length: 6 }, (_, i) =>
      edit(id, { op: "add", type: "markers", fields: { name: `M${i}`, time: i, mixId } }),
    ),
  );
  assert.ok(results.every((r) => r.status === 200));
  assert.equal((await call(`tracks/${id}`)).markers.length, 6);
});

test("lyrics don't silently overwrite", async () => {
  const { id } = await track();
  assert.equal((await edit(id, { op: "lyrics", text: "one", baseRev: 0 })).status, 200);
  assert.equal((await edit(id, { op: "lyrics", text: "two", baseRev: 0 })).status, 409);
  assert.equal((await call(`tracks/${id}`)).lyrics.text, "one");
});

test("comments and markers need a moment and a mix", async () => {
  const { id } = await track();
  const add = (fields, type = "comments") => edit(id, { op: "add", type, fields });
  const mixId = await mixFor(id);
  assert.equal((await add({ text: "hi", time: 3, mixId: "nope" })).status, 400);
  assert.equal((await add({ text: "hi", mixId })).status, 400);
  assert.equal((await add({ name: "Verse", time: 1 }, "markers")).status, 400);
  const { comments } = await add({ text: "hi", time: 3, mixId });
  assert.deepEqual([comments[0].time, comments[0].mixId], [3, mixId]);
});

test("to-dos need no mix, and can be ticked, deleted and restored", async () => {
  const { id } = await track();
  const change = (op, extra) => edit(id, { op, type: "todos", ...extra });
  assert.equal((await change("add", { fields: { text: "  " } })).status, 400);
  assert.equal((await change("add", { fields: {} })).status, 400);
  await change("add", { fields: { text: "Redo the vocals" } });
  const { todos } = await change("add", { fields: { text: "Pick a name" } });
  assert.deepEqual(todos.map((t) => [t.text, t.by]), [["Redo the vocals", "Jo"], ["Pick a name", "Jo"]]);
  const open = async () => (await call("band")).tracks.find((t) => t.id === id).todos;
  assert.equal(await open(), 2);
  await change("update", { id: todos[0].id, fields: { done: true } });
  assert.equal(await open(), 1);
  await change("delete", { id: todos[1].id });
  assert.equal(await open(), 0);
  await change("restore", { id: todos[1].id });
  assert.equal(await open(), 1);
});

test("markers copy to a new mix without touching the old one", async () => {
  const { id } = await track();
  const from = await mixFor(id);
  await edit(id, { op: "add", type: "markers", fields: { name: "Verse", time: 1, mixId: from } });
  const to = await mixFor(id);
  const { markers } = await edit(id, { op: "copyMarkers", from, to });
  assert.deepEqual(markers.map((m) => m.mixId), [from, to]);
  assert.notEqual(markers[0].id, markers[1].id);
});

test("tempo is per mix, and new mixes start with the last one's", async () => {
  const { id } = await track();
  const first = await mixFor(id);
  const set = (fileId, bpm) => edit(id, { op: "update", type: "files", id: fileId, fields: { bpm } });
  assert.equal((await set(first, 9000)).status, 400);
  assert.equal((await set(first, "120")).status, 400);
  await set(first, 92.5);
  const second = await mixFor(id);
  const { files } = await set(first, null);
  assert.deepEqual(files.map((f) => f.bpm), [null, 92.5]);
  assert.equal(files[1].id, second);
});

test("files can be dated, defaulting to today", async () => {
  const { id } = await track();
  const today = new Date().toISOString().slice(0, 10);
  assert.equal((await upload(id)).files[0].date, today);
  const { files } = await upload(id, { date: "2019-03-02" });
  assert.equal(files[1].date, "2019-03-02");
  const set = (date) => edit(id, { op: "update", type: "files", id: files[1].id, fields: { date } });
  assert.equal((await set("2020-02-29")).files[1].date, "2020-02-29");
  for (const bad of ["2021-02-29", "yesterday", "", null]) assert.equal((await set(bad)).status, 400);
});

test("every lyrics version is kept and readable", async () => {
  const { id } = await track();
  await edit(id, { op: "lyrics", text: "one", baseRev: 0 });
  const t = await edit(id, { op: "lyrics", text: "two", baseRev: 1 });
  assert.equal(t.lyrics.text, "two");
  assert.deepEqual(t.lyricsHistory.map((v) => [v.rev, v.text]), [[1, undefined]]);
  assert.equal((await call(`tracks/${id}/lyrics/1`)).text, "one");
});

test("projects group tracks and share artwork", async () => {
  const project = await call("projects", { title: "Album" });
  const { id } = await call("tracks", { title: "Song", projectId: project.id });
  const art = { kind: "artwork", accent: "#ff8800", panel: "#101010" };
  const size = 3;
  const up = await call(`projects/${project.id}/uploads`, { size, kind: "artwork" });
  const { url } = await call(`projects/${project.id}/uploads/${up.fileId}/part`, { uploadId: up.uploadId, n: 1 });
  const etag = (await fetch(origin + url, { method: "PUT", body: "jpg" })).headers.get("etag");
  const done = { uploadId: up.uploadId, parts: [{ n: 1, etag }], file: art };
  await call(`projects/${project.id}/uploads/${up.fileId}/complete`, done);
  let t = await call(`tracks/${id}`);
  assert.equal(t.project.artwork.accent, "#ff8800");
  assert.equal(await (await fetch(origin + t.project.artwork.url)).text(), "jpg");
  assert.equal((await call(`projects/${project.id}/uploads`, { size, kind: "file" })).status, 400);
  assert.equal((await edit(id, { op: "move", projectId: "a".repeat(16) })).status, 404);
  // Deleting a project must not take its tracks with it
  await call(`projects/${project.id}/edit`, { op: "delete" });
  t = await call(`tracks/${id}`);
  assert.deepEqual([t.title, t.project], ["Song", null]);
});

test("projects keep named running orders", async () => {
  const project = await call("projects", { title: "Album" });
  const change = (op, extra) => call(`projects/${project.id}/edit`, { by: "Jo", op, type: "orders", ...extra });
  const [a, b] = [(await track()).id, (await track()).id];
  assert.equal((await change("add", { fields: { name: "Mine" } })).status, 400);
  assert.equal((await change("add", { fields: { name: "Mine", trackIds: ["../x"] } })).status, 400);
  assert.equal((await change("add", { fields: { name: "Mine", trackIds: a } })).status, 400);
  const { orders } = await change("add", { fields: { name: "Mine", trackIds: [a, b, a] } });
  assert.deepEqual([orders[0].name, orders[0].trackIds, orders[0].by, orders[0].mixId], ["Mine", [a, b], "Jo", undefined]);
  await change("update", { id: orders[0].id, fields: { trackIds: [b, a] } });
  const seen = (await call("band")).projects.find((p) => p.id === project.id);
  assert.deepEqual([seen.orders[0].name, seen.orders[0].trackIds], ["Mine", [b, a]]);
  assert.ok((await change("delete", { id: orders[0].id })).orders[0].deletedAt);
  // Only orders: projects have no to-dos or lyrics, and tracks have no orders
  assert.equal((await call(`projects/${project.id}/edit`, { op: "add", type: "todos", fields: { text: "x" } })).status, 400);
  assert.equal((await change("lyrics", { text: "x", baseRev: 0 })).status, 400);
  assert.equal((await edit(a, { op: "add", type: "orders", fields: { name: "x", trackIds: [] } })).status, 400);
});

test("projects saved before running orders still take them", async () => {
  const { id } = await call("projects", { title: "Old" });
  const key = `bands/${band.id}/projects/${id}/project.json`;
  const { value: old, etag } = await storage.getJson(key);
  delete old.orders;
  await storage.putJson(key, old, etag);
  const made = await call(`projects/${id}/edit`, { op: "add", type: "orders", fields: { name: "A", trackIds: [] } });
  assert.equal(made.orders.length, 1);
});

test("tracks saved by the first version still open", async () => {
  const { id } = await track();
  const mix = await mixFor(id);
  const key = `bands/${band.id}/tracks/${id}/track.json`;
  const { value: old, etag } = await storage.getJson(key);
  delete old.projectId;
  delete old.lyricsHistory;
  delete old.todos;
  old.files.push({ id: "s".repeat(16), kind: "stem", name: "Bass", filename: "b.mp3" });
  old.comments.push({ id: "c".repeat(16), text: "x", time: 1, by: "Jo", source: "stems" });
  await storage.putJson(key, old, etag);
  assert.equal((await call("band")).status, 200);
  const t = await call(`tracks/${id}`);
  assert.deepEqual(t.todos, []);
  assert.deepEqual([t.files[1].mixId, t.comments[0].mixId, t.projectId], [mix, mix, null]);
});

test("multipart upload joins up, supports ranges, rejects tampered URLs", async () => {
  const { id } = await track();
  const { files } = await upload(id, { chunks: ["hello ", "big ", "session"] });
  const url = origin + files[0].downloadUrl;
  assert.equal(await (await fetch(url)).text(), "hello big session");
  const part = await fetch(url, { headers: { range: "bytes=6-8" } });
  assert.equal(part.status, 206);
  assert.equal(await part.text(), "big");
  assert.equal((await fetch(url.replace("inline=0", "inline=1"))).status, 403);
});

test("uploaded HTML never opens as a page", async () => {
  const { id } = await track();
  const { files } = await upload(id, { name: "x.html" });
  const res = await fetch(origin + files[0].url);
  assert.match(res.headers.get("content-disposition"), /^attachment/);
  assert.equal(res.headers.get("content-type"), "application/octet-stream");
});

test("stem limit, delete and restore", async () => {
  const { id } = await track();
  const mixId = await mixFor(id);
  const other = await mixFor(id);
  let t;
  for (let i = 0; i < MAX_STEMS; i++) t = await upload(id, { kind: "stem", name: `${i}.mp3`, mixId });
  assert.equal((await upload(id, { kind: "stem", mixId })).status, 409);
  assert.equal((await upload(id, { kind: "stem", mixId: other })).status, 200);
  const first = t.files.find((f) => f.kind === "stem").id;
  await edit(id, { op: "delete", type: "files", id: first });
  assert.equal((await upload(id, { kind: "stem", mixId })).status, 200);
  assert.equal((await edit(id, { op: "restore", type: "files", id: first })).status, 409);
});

test("renaming a band keeps its link", async () => {
  const other = await createBand(storage, "Old");
  await renameBand(storage, other.id, "New");
  assert.equal((await call("band", null, other.code)).name, "New");
});

test("resetting the link kills the old one", async () => {
  const old = band.code;
  band = await resetLink(storage, band.id);
  assert.equal((await call("band", null, old)).status, 404);
  assert.equal((await call("band")).name, "Testers");
});

test("the page asks for the current script and styles", () => {
  const read = (file) => fs.readFileSync(new URL(`../releases/${file}`, import.meta.url));
  const links = { "mp3-worker.js": "projects.js", "pitch-worklet.js": "projects.js", "record-worklet.js": "projects-record.js", "projects-record.js": "projects.html", "projects.js": "projects.html", "style/projects.css": "projects.html" };
  for (const [file, from] of Object.entries(links)) {
    const link = `${file}?v=${createHash("sha256").update(read(file)).digest("hex").slice(0, 8)}`;
    assert.ok(read(from).includes(`"${link}"`), `${file} has changed: use "${link}" in releases/${from}`);
  }
});
