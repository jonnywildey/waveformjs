#!/usr/bin/env node
// band/cli.mjs — manage bands (local storage only for now)
//
//   node band/cli.mjs list
//   node band/cli.mjs new "Band Name"
//   node band/cli.mjs rename <band-id> "New Name"
//   node band/cli.mjs reset-link <band-id>    new secret link, old one stops working

import path from "node:path";
import { fileURLToPath } from "node:url";
import { createBand, listBands, renameBand, resetLink } from "./api.mjs";
import { createFsStorage } from "./fs-storage.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const storage = createFsStorage(process.env.BAND_DATA || path.join(here, "..", "band-data"));
const [command, arg, name] = process.argv.slice(2);
const show = (b) => console.log(`${b.name}  (id ${b.id})\n  band.html#${b.code}`);

if (command === "list") (await listBands(storage)).forEach(show);
else if (command === "new" && arg) show(await createBand(storage, arg));
else if (command === "rename" && arg && name) show(await renameBand(storage, arg, name));
else if (command === "reset-link" && arg) show(await resetLink(storage, arg));
else {
  console.error('Usage: node band/cli.mjs list | new "Band Name" | rename <band-id> "New Name" | reset-link <band-id>');
  process.exit(1);
}
