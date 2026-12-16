#!/usr/bin/env node
// wip.js — unlisted work-in-progress releases, served from R2
//
// Everything for a WIP release (audio, artwork, waveforms, config.json) lives in
// the gitignored wip/<code>/ folder locally and in r2:alphabetsheaven/wip/<code>/.
// The site's generic releases/wip.html?code=<code> page loads it from there, so
// nothing about a WIP release is ever committed.
//
// Requirements: Node.js 18+, ffmpeg, rclone (with an "r2" remote, as sync-audio.sh)
//
// Usage:
//   node wip.js new "<audio-directory>" [code]
//       Creates wip/<code>/ (random code if omitted): copies the MP3s and the
//       first image found, makes the vignetted background, generates waveforms
//       and writes a config.json skeleton for you to edit.
//
//   node wip.js sync <code>
//       Regenerates waveforms for the MP3s in wip/<code>/, then mirrors the
//       folder to R2. Run again whenever you swap in a new mix.
//
//   node wip.js remove <code>
//       Deletes wip/<code>/ from R2 (the share link stops working). Keeps the
//       local folder.
//
// Set SITE_URL (e.g. SITE_URL=https://example.com) to print full share links.

"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");

const ROOT = __dirname;
const WIP_DIR = path.join(ROOT, "wip");
const REMOTE = "r2:alphabetsheaven/wip";
const CODE_RE = /^[A-Za-z0-9_-]+$/;

const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { stdio: "inherit", ...opts });

function shareLink(code) {
  const site = (process.env.SITE_URL || "").replace(/\/$/, "");
  return `${site ? site + "/" : ""}wip.html?code=${code}`;
}

function requireCode(code) {
  if (!code || !CODE_RE.test(code)) {
    console.error("Code must be letters, numbers, - or _");
    process.exit(1);
  }
  const dir = path.join(WIP_DIR, code);
  return dir;
}

// Same rule as generate-batch.js:
// "02 - Alphabets Heaven - Dream World.mp3" → "dream-world.mp3"
function toSlug(filename) {
  const parts = path.basename(filename).split(" - ");
  return parts[parts.length - 1].toLowerCase().replace(/\s+/g, "-");
}

const titleFromFile = (f) =>
  path
    .basename(f, path.extname(f))
    .split(" - ")
    .pop()
    .replace(/^\d+[\s._-]*/, "");

const mp3sIn = (dir) =>
  fs
    .readdirSync(dir)
    .filter((f) => /\.mp3$/i.test(f))
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));

function generateWaveforms(dir) {
  // Run from inside the folder with slug "." so output is svg/<x>.svg, json/<x>.json
  fs.rmSync(path.join(dir, "svg"), { recursive: true, force: true });
  fs.rmSync(path.join(dir, "json"), { recursive: true, force: true });
  run("node", [path.join(ROOT, "generate-batch.js"), dir, "."], { cwd: dir });
}

function cmdNew(audioDir, code) {
  if (!audioDir || !fs.existsSync(audioDir)) {
    console.error('Usage: node wip.js new "<audio-directory>" [code]');
    process.exit(1);
  }
  code = code || crypto.randomBytes(6).toString("base64url");
  const dir = requireCode(code);
  if (fs.existsSync(dir)) {
    console.error(`wip/${code}/ already exists`);
    process.exit(1);
  }

  const mp3s = mp3sIn(audioDir);
  if (!mp3s.length) {
    console.error(`No .mp3 files in ${audioDir}`);
    process.exit(1);
  }
  const skipped = fs
    .readdirSync(audioDir)
    .filter((f) => /\.(m4a|wav|aiff?|flac|ogg)$/i.test(f));
  if (skipped.length)
    console.warn(`Skipping non-MP3 audio (convert to MP3 first): ${skipped.join(", ")}`);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of mp3s) fs.copyFileSync(path.join(audioDir, f), path.join(dir, f));

  let artwork = "";
  let background = "";
  const image = fs.readdirSync(audioDir).find((f) => /\.(jpe?g|png)$/i.test(f));
  if (image) {
    artwork = "artwork" + path.extname(image).toLowerCase();
    fs.copyFileSync(path.join(audioDir, image), path.join(dir, artwork));
    run("node", [path.join(ROOT, "add-vignette.js"), path.join(dir, artwork)]);
    background = artwork.replace(/(\.\w+)$/, "back$1");
  } else {
    console.warn("No image found — add one and set artwork/background in config.json");
  }

  generateWaveforms(dir);

  const config = {
    artist: "Alphabets Heaven",
    title: "Work in progress",
    year: new Date().getFullYear(),
    label: "",
    credits: [],
    artwork,
    background,
    theme: {
      accent: "#9b72cf",
      accentRgb: "155, 114, 207",
      panelRgb: "18, 10, 38",
      bgOverlay: "rgba(5, 0, 18, 0.85)",
    },
    links: [],
    tracks: mp3s.map((f) => {
      const slug = toSlug(f);
      return {
        id: slug.replace(/\.mp3$/i, ""),
        url: f,
        svgId: slug,
        title: titleFromFile(f),
      };
    }),
  };
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify(config, null, 2) + "\n");

  console.log(`
Created wip/${code}/
  1. Edit wip/${code}/config.json (title, theme, track titles…)
  2. node wip.js sync ${code}
  3. Share: ${shareLink(code)}
`);
}

function cmdSync(code) {
  const dir = requireCode(code);
  if (!fs.existsSync(path.join(dir, "config.json"))) {
    console.error(`No wip/${code}/config.json — run "node wip.js new" first`);
    process.exit(1);
  }
  const config = JSON.parse(fs.readFileSync(path.join(dir, "config.json"), "utf8"));

  generateWaveforms(dir);

  // Catch config/file mismatches before they become a broken page
  const files = new Set(mp3sIn(dir));
  for (const t of config.tracks) {
    if (/^https?:/.test(t.url)) continue;
    if (!files.has(t.url)) console.warn(`  ! config track "${t.title}": ${t.url} not found`);
    if (!fs.existsSync(path.join(dir, "svg", t.svgId + ".svg")))
      console.warn(`  ! config track "${t.title}": svg/${t.svgId}.svg not generated`);
  }
  const used = new Set(config.tracks.map((t) => t.url));
  for (const f of files) if (!used.has(f)) console.warn(`  ! ${f} is not in config.json`);

  run("rclone", [
    "sync", dir, `${REMOTE}/${code}`,
    "--exclude", ".DS_Store",
    "--exclude", "._*",
    "--progress",
    "--transfers", "4",
  ]);
  console.log(`\nLive at: ${shareLink(code)}`);
}

function cmdRemove(code) {
  requireCode(code);
  run("rclone", ["purge", `${REMOTE}/${code}`]);
  console.log(`Removed ${REMOTE}/${code} (local wip/${code}/ kept)`);
}

const [, , cmd, ...args] = process.argv;
if (cmd === "new") cmdNew(...args);
else if (cmd === "sync") cmdSync(...args);
else if (cmd === "remove") cmdRemove(...args);
else {
  console.error("Usage: node wip.js new|sync|remove … (see top of wip.js)");
  process.exit(1);
}
