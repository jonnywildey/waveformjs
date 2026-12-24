#!/usr/bin/env node
// projects/cli.mjs — manage bands
//
//   node projects/cli.mjs list
//   node projects/cli.mjs new "Band Name"
//   node projects/cli.mjs rename <band-id> "New Name"
//   node projects/cli.mjs reset-link <band-id>    new secret link, old one stops working
//   node projects/cli.mjs publish <band-id>       copy a band from this computer to the online one
//
// Add --online to the first four to manage the online bands. SITE_URL=https://… prints full links.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createBand, listBands, renameBand, resetLink } from "./api.mjs";
import { createFsStorage } from "./fs-storage.mjs";
import { createRcloneStorage, rclone, REMOTE } from "./rclone-storage.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const DATA = process.env.BAND_DATA || path.join(here, "..", "projects-data");
const args = process.argv.slice(2);
const online = args.includes("--online");
const [command, arg, name] = args.filter((a) => a !== "--online");
const local = () => createFsStorage(DATA);
const site = (process.env.SITE_URL || "").replace(/\/?$/, process.env.SITE_URL ? "/" : "");
const show = (b) => console.log(`${b.name}  (id ${b.id})\n  ${site}projects.html#${b.code}`);

async function publish(id) {
  const band = (await listBands(local())).find((b) => b.id === id);
  if (!band) throw new Error("No band with that id on this computer");
  // Never copy over a band that's already in use online
  if (await createRcloneStorage().getJson(`bands/${id}/band.json`))
    throw new Error(`${band.name} is already online. Copying again could undo people's changes there.`);
  const uploads = path.join(DATA, ".uploads");
  if (fs.existsSync(uploads) && fs.readdirSync(uploads).length)
    console.warn("Note: there are unfinished uploads on this computer. They won't be copied.");

  const from = path.join(DATA, "bands", id);
  const to = `${REMOTE}/bands/${id}`;
  const skip = ["--exclude", "/band.json", "--exclude", "*.tmp", "--exclude", ".DS_Store"];
  console.log(`Copying ${band.name}. If it stops halfway, run it again to continue.`);
  rclone(["copy", from, to, ...skip, "--progress", "--transfers", "4"]);
  rclone(["check", from, to, ...skip, "--one-way"]);
  // These switch it on, so they go last
  rclone(["copyto", path.join(DATA, "links", `${band.code}.json`), `${REMOTE}/links/${band.code}.json`]);
  rclone(["copyto", path.join(from, "band.json"), `${to}/band.json`]);
  console.log("\nCopied and checked. From now on use the online link; changes on this computer don't sync.");
  show(band);
}

try {
  const storage = online ? createRcloneStorage() : local();
  if (command === "list") (await listBands(storage)).forEach(show);
  else if (command === "new" && arg) show(await createBand(storage, arg));
  else if (command === "rename" && arg && name) show(await renameBand(storage, arg, name));
  else if (command === "reset-link" && arg) show(await resetLink(storage, arg));
  else if (command === "publish" && arg) await publish(arg);
  else
    throw new Error(
      'Usage: node projects/cli.mjs list | new "Band Name" | rename <band-id> "New Name" | reset-link <band-id>  [--online]\n       node projects/cli.mjs publish <band-id>',
    );
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
